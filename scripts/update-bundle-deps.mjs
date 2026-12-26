#!/usr/bin/env node
/**
 * Deterministic bundled dependency update flow with built-in verify slice.
 *
 * `--lock-only` regenerates scripts/bundle-package-lock.json (+ the pin) from
 * the current manifests without proposing updates — the one regeneration path
 * after adding or removing a runtime dependency. `--refresh a,b` additionally
 * re-resolves the named packages (every copy, nested ones included) to the
 * newest versions their dependents' ranges allow — how a transitive advisory
 * fix reaches the lock.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  BUNDLE_PATHS,
  buildPinPackages,
  readJson,
  readTierRegistry,
  repoRoot
} from "./lib/bundle-dep-registry.mjs";

const root = repoRoot(import.meta.url);

function parseArgs(argv) {
  return {
    dryRun: argv.includes("--dry-run"),
    lockOnly: argv.includes("--lock-only"),
    refresh: (() => {
      const idx = argv.indexOf("--refresh");
      return idx >= 0 ? (argv[idx + 1] ?? "").split(",").filter(Boolean) : [];
    })(),
    cveOnly: argv.includes("--cve-only"),
    tier: (() => {
      const idx = argv.indexOf("--tier");
      return idx >= 0 ? argv[idx + 1] : null;
    })(),
    scope: (() => {
      const idx = argv.indexOf("--scope");
      return idx >= 0 ? argv[idx + 1] : "patch";
    })(),
    auditFixture: (() => {
      const idx = argv.indexOf("--audit-fixture");
      return idx >= 0 ? argv[idx + 1] : null;
    })()
  };
}

function run(cmd, args, options = {}) {
  const result = spawnSync(cmd, args, {
    cwd: options.cwd ?? root,
    encoding: "utf8",
    env: { ...process.env, ...options.env }
  });
  if (result.status !== 0 && !options.allowFail) {
    throw new Error(
      `${cmd} ${args.join(" ")} failed (${result.status}): ${result.stderr || result.stdout}`
    );
  }
  return result;
}

function readAuditJson(fixture) {
  if (fixture) {
    return JSON.parse(readFileSync(fixture, "utf8"));
  }
  const result = run("npm", ["audit", "--omit=dev", "--json", "--audit-level=none"], {
    allowFail: true
  });
  try {
    return JSON.parse(result.stdout || "{}");
  } catch {
    return {};
  }
}

function listOutdated() {
  const result = run("npm", ["outdated", "--omit=dev", "--json"], { allowFail: true });
  try {
    return JSON.parse(result.stdout || "{}");
  } catch {
    return {};
  }
}

function cvePackages(auditJson) {
  const names = new Set();
  for (const adv of Object.values(auditJson.advisories ?? {})) {
    if (adv.severity !== "high" && adv.severity !== "critical") continue;
    if (adv.module_name) names.add(adv.module_name);
  }
  return names;
}

function proposeUpdates(outdated, auditJson, options) {
  const { byName } = readTierRegistry(root);
  const cveSet = cvePackages(auditJson);
  /** @type {Array<{ name: string; current: string; wanted: string; latest: string; tier: string; cve: boolean; major: boolean }>} */
  const rows = [];

  for (const [name, info] of Object.entries(outdated)) {
    const tierEntry = byName.get(name);
    if (!tierEntry) continue;
    const tier = tierEntry.tier;
    if (options.tier && tier !== options.tier) continue;
    const current = info.current ?? "?";
    const wanted = info.wanted ?? info.latest ?? current;
    const latest = info.latest ?? wanted;
    const major = wanted !== "?" && latest !== "?" && wanted.split(".")[0] !== latest.split(".")[0];
    const hasCve = cveSet.has(name);
    if (options.cveOnly && !hasCve) continue;
    if (options.scope === "patch" && wanted !== current && !hasCve) {
      // still include when wanted differs within semver from current
    }
    rows.push({ name, current, wanted, latest, tier, cve: hasCve, major });
  }

  if (options.cveOnly && cveSet.size > 0 && rows.length === 0) {
    for (const name of cveSet) {
      rows.push({
        name,
        current: outdated[name]?.current ?? "?",
        wanted: outdated[name]?.wanted ?? "?",
        latest: outdated[name]?.latest ?? "?",
        tier: byName.get(name)?.tier ?? "?",
        cve: true,
        major: false
      });
    }
  }

  return rows.sort((a, b) => a.name.localeCompare(b.name));
}

function printTable(rows) {
  if (rows.length === 0) {
    console.log("No dependency updates proposed.");
    return;
  }
  console.log("Proposed bundle dependency updates:");
  for (const row of rows) {
    const flags = [row.cve ? "CVE" : null, row.major ? "MAJOR" : null, `tier-${row.tier}`]
      .filter(Boolean)
      .join(", ");
    console.log(
      `- ${row.name}: ${row.current} -> wanted ${row.wanted} (latest ${row.latest}) [${flags}]`
    );
  }
}

/** Drop every copy of the named packages so npm resolves them afresh. */
export function dropLockEntries(lock, names) {
  const dropped = new Set(names);
  for (const key of Object.keys(lock.packages ?? {})) {
    if (dropped.has(key.split("node_modules/").pop())) delete lock.packages[key];
  }
}

function regenerateBundleLock(refresh = []) {
  const stage = mkdtempSync(path.join(tmpdir(), "mokun-bundle-update-"));
  try {
    writeFileSync(
      path.join(stage, "package.json"),
      readFileSync(path.join(root, "packages/host/package.json"))
    );
    const versionsJson = path.join(stage, "bundle-dep-versions.json");
    run("node", [
      path.join(root, "scripts/resolve-bundle-deps.mjs"),
      root,
      path.join(stage, "package.json"),
      path.join(root, "packages/runtime/package.json"),
      versionsJson
    ]);
    mkdirSync(path.join(stage, "packages"), { recursive: true });
    run("cp", ["-r", path.join(root, "packages/core"), path.join(stage, "packages/core")]);
    run("cp", ["-r", path.join(root, "packages/runtime"), path.join(stage, "packages/runtime")]);
    run("cp", [
      "-r",
      path.join(root, "packages/codegraph"),
      path.join(stage, "packages/codegraph")
    ]);
    // Seed with the committed lock so npm keeps every existing resolution and
    // only resolves what the manifests added — a fresh resolve would silently
    // float `^` ranges past the versions the monorepo tested. The workspace
    // (`@mokun/*`) entries are dropped: npm treats a locked `file:` entry as
    // authoritative and would never read the new runtime dependencies.
    const committedLock = path.join(root, BUNDLE_PATHS.bundleLock);
    if (existsSync(committedLock)) {
      const seed = JSON.parse(readFileSync(committedLock, "utf8"));
      for (const key of Object.keys(seed.packages ?? {})) {
        if (key.startsWith("node_modules/@mokun/")) delete seed.packages[key];
      }
      dropLockEntries(seed, refresh);
      writeFileSync(path.join(stage, "package-lock.json"), `${JSON.stringify(seed, null, 2)}\n`);
    }
    // A dropped entry can leave a dependency of an untouched node unresolved
    // after the first install; the second one completes the graph.
    for (let pass = 0; pass < (refresh.length > 0 ? 2 : 1); pass += 1) {
      run("npm", ["install", "--omit=dev", "--install-links", "--no-audit", "--no-fund"], {
        cwd: stage
      });
    }
    writeFileSync(
      path.join(root, BUNDLE_PATHS.bundleLock),
      readFileSync(path.join(stage, "package-lock.json"))
    );
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

function verifySlice(auditFixture) {
  run("npm", ["run", "typecheck"]);
  run("npm", ["test"]);
  run("node", ["scripts/sync-bundle-dep-pin.mjs"]);
  const freshnessArgs = ["scripts/release/check-bundle-freshness.mjs"];
  if (auditFixture) freshnessArgs.push("--audit-fixture", auditFixture);
  run("node", freshnessArgs);
  run("bash", ["scripts/release/bundle-soak.sh", "--quick"], { allowFail: false });
}

function main() {
  const options = parseArgs(process.argv);
  if (options.lockOnly) {
    regenerateBundleLock(options.refresh);
    run("node", ["scripts/sync-bundle-dep-pin.mjs"]);
    run("node", [
      "scripts/release/check-bundle-freshness.mjs",
      "--skip-audit",
      "--skip-release-freshness"
    ]);
    console.log(`wrote ${BUNDLE_PATHS.bundleLock} + ${BUNDLE_PATHS.pin} — commit both.`);
    return;
  }
  const auditJson = readAuditJson(options.auditFixture);
  const outdated = listOutdated();
  const rows = proposeUpdates(outdated, auditJson, options);
  printTable(rows);

  if (options.auditFixture && cvePackages(auditJson).size > 0) {
    console.error("REGRESSIONS: simulated high/critical CVE advisory present — update blocked.");
    process.exit(1);
  }

  if (options.dryRun || rows.length === 0) {
    console.log("READY (dry-run — no changes applied)");
    return;
  }

  for (const row of rows) {
    if (row.major) {
      console.error(
        `REGRESSIONS: major update for ${row.name} requires explicit approval — re-run without --dry-run after soak`
      );
      process.exit(1);
    }
    run("npm", ["install", `${row.name}@${row.wanted}`, "--save-exact", "-w", "packages/runtime"], {
      allowFail: false
    });
  }

  regenerateBundleLock();
  run("node", ["scripts/sync-bundle-dep-pin.mjs"]);
  const before = readJson(root, BUNDLE_PATHS.pin);
  const after = buildPinPackages(root);
  console.log(
    `Pin diff: ${Object.keys(before.packages).length} -> ${Object.keys(after.packages).length} packages`
  );

  try {
    verifySlice(options.auditFixture);
    console.log("READY");
  } catch (err) {
    console.error(`REGRESSIONS: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : "";
const self = new URL(import.meta.url).pathname;
if (entry && entry.endsWith("update-bundle-deps.mjs")) {
  main();
}
