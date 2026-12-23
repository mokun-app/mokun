#!/usr/bin/env node
/**
 * Release gate: bundle dependency freshness, pin drift, tier completeness, CVE
 * audit, and the age and security fixes of the bundled Node and llama.cpp.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  BUNDLE_PATHS,
  buildPinPackages,
  compareBundleLockManifest,
  comparePinDrift,
  parseNodeMajorMinor,
  readJson,
  readJsonIfExists,
  readStagingVersions,
  readTierRegistry,
  repoRoot,
  listBundledDirectPackageNames,
  readBundleInstallPolicy
} from "../lib/bundle-dep-registry.mjs";
import {
  fetchNodeReleases,
  fetchSecurityAdvisories,
  missedNodeSecurityReleases,
  npmLatestIsAffected,
  staleBaselineEntries,
  staleEnginePin
} from "./advisory-freshness.mjs";

const root = repoRoot(import.meta.url);

function parseArgs(argv) {
  const options = {
    auditFixture: null,
    skipAudit: false,
    skipReleaseFreshness: false
  };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--audit-fixture") {
      options.auditFixture = argv[++i] ?? null;
    } else if (arg === "--skip-audit") {
      options.skipAudit = true;
    } else if (arg === "--skip-release-freshness") {
      options.skipReleaseFreshness = true;
    }
  }
  return options;
}

function fail(errors) {
  console.error("bundle freshness check failed:");
  for (const err of errors) console.error(`- ${err}`);
  process.exit(1);
}

function runNpmAudit(cwd) {
  try {
    const raw = execFileSync(
      "npm",
      ["audit", "--omit=dev", "--json", "--package-lock-only", "--audit-level=none"],
      { cwd, encoding: "utf8", env: { ...process.env, npm_config_audit: "true" } }
    );
    return parseAuditReport(raw);
  } catch (error) {
    const stdout = error && typeof error === "object" ? error.stdout : undefined;
    if (typeof stdout === "string" && stdout.trim()) return parseAuditReport(stdout);
    throw error;
  }
}

/**
 * Build a live audit stage from the committed staging lock.
 *
 * `npm audit` resolves reachability from the live root dependency tree, not
 * from lock package entries: auditing a lock whose root entry (name + file:
 * workspace links) does not match the audit stage always returns 0
 * vulnerabilities — the committed staging lock audited verbatim passed while
 * the identical version graph, resolved as real dependencies, carried
 * high/critical advisories. Re-resolving the staging dependency set with
 * `npm install --package-lock-only` produces the tree npm actually sees, at
 * the exact versions the bundle ships.
 */
export function buildLiveAuditStage(rootDir) {
  const stage = mkdtempSync(path.join(tmpdir(), "mokun-bundle-audit-"));
  const lock = JSON.parse(readFileSync(path.join(rootDir, BUNDLE_PATHS.bundleLock), "utf8"));
  const lockPackages = lock.packages ?? {};
  const rootEntry = lockPackages[""] ?? {};
  const rootDeps = {
    ...(rootEntry.dependencies ?? {}),
    ...(rootEntry.optionalDependencies ?? {})
  };
  // Workspace links (file:packages/*) cannot resolve in an isolated audit
  // stage; their subtree is audited via the hoisted direct packages below.
  for (const name of Object.keys(rootDeps)) {
    if (String(rootDeps[name]).startsWith("file:")) delete rootDeps[name];
  }
  // The staging lock pins only top-level entries to exact versions; nested
  // entries are version-ranged. Declare every direct staging package as a
  // prod dependency so npm re-resolves the full graph from those pins —
  // dev/peer-only entries stay out of the audit. npm-aliased entries
  // (name@alias, entry.name != path name) keep their `npm:<real>@<range>`
  // spec so the alias resolves.
  const stageDeps = {};
  for (const [entryPath, entry] of Object.entries(lockPackages)) {
    if (!entryPath.startsWith("node_modules/") || entryPath.includes("/node_modules/")) continue;
    const name = entryPath.slice("node_modules/".length);
    if (name.startsWith("@mokun/")) continue;
    // Platform-specific optionalDependency binaries (multi-arch packages)
    // fail EBADPLATFORM when re-resolved on the wrong host; npm re-resolves
    // them from their parent package on demand.
    if (entry.optional && entry.os) continue;
    if (entry.optional && entry.cpu) continue;
    if (rootDeps[name] !== undefined) {
      stageDeps[name] = rootDeps[name];
    } else if (!entry.dev && entry.version) {
      const isAlias = Boolean(entry.name) && entry.name !== name;
      stageDeps[name] = isAlias ? `npm:${entry.name}@${entry.version}` : entry.version;
    }
  }
  writeFileSync(
    path.join(stage, "package.json"),
    `${JSON.stringify(
      {
        name: "mokun-bundle-audit",
        private: true,
        dependencies: stageDeps,
        overrides: readBundleInstallPolicy(rootDir).overrides
      },
      null,
      2
    )}\n`
  );
  return stage;
}

function runLiveStageAudit(stage) {
  execFileSync(
    "npm",
    ["install", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"],
    { cwd: stage, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
  );
  return runNpmAudit(stage);
}

function auditViolations(auditJson, directNames, options = {}) {
  const advisories = normalizeAuditReport(auditJson);
  /** @type {string[]} */
  const critical = [];
  /** @type {string[]} */
  const high = [];
  /** @type {string[]} */
  const transitive = [];
  const prodDependencyCount = auditJson?.metadata?.dependencies?.prod ?? null;

  for (const adv of advisories) {
    const sev = adv.severity;
    if (sev !== "high" && sev !== "critical") continue;
    const packageName = adv.packageName ?? "unknown";
    const isDirect = adv.isDirect === true || directNames.has(packageName);
    const line = `${packageName}: ${sev} (${adv.title ?? adv.url ?? adv.id ?? "advisory"})`;
    if (isDirect) {
      if (sev === "critical") critical.push(line);
      else high.push(line);
    } else {
      transitive.push(line);
    }
  }
  return { critical, high, transitive, prodDependencyCount };
}

function parseAuditReport(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw || "");
  } catch (error) {
    throw new Error(
      `npm audit returned invalid JSON: ${error instanceof Error ? error.message : String(error)}`
    );
  }
  normalizeAuditReport(parsed);
  return parsed;
}

function normalizeAuditReport(auditJson) {
  if (!auditJson || typeof auditJson !== "object" || Array.isArray(auditJson)) {
    throw new Error("npm audit returned an invalid report object");
  }
  const severities = new Set(["info", "low", "moderate", "high", "critical"]);
  if (auditJson.auditReportVersion === 2) {
    if (
      !auditJson.vulnerabilities ||
      typeof auditJson.vulnerabilities !== "object" ||
      Array.isArray(auditJson.vulnerabilities)
    ) {
      throw new Error("npm audit v2 report is missing vulnerabilities");
    }
    return Object.entries(auditJson.vulnerabilities).map(([name, vulnerability]) => {
      if (!vulnerability || typeof vulnerability !== "object" || Array.isArray(vulnerability)) {
        throw new Error(`npm audit v2 vulnerability ${name} has an invalid shape`);
      }
      if (!severities.has(vulnerability.severity)) {
        throw new Error(`npm audit v2 vulnerability ${name} has a missing or unknown severity`);
      }
      const via = Array.isArray(vulnerability.via) ? vulnerability.via : [];
      const advisory = via.find((item) => item && typeof item === "object") ?? {};
      return {
        packageName: typeof vulnerability.name === "string" ? vulnerability.name : name,
        severity: vulnerability.severity,
        isDirect: vulnerability.isDirect === true,
        title: advisory.title,
        url: advisory.url,
        id: advisory.source ?? advisory.name
      };
    });
  }
  if (
    (auditJson.auditReportVersion === undefined || auditJson.auditReportVersion === 1) &&
    auditJson.advisories &&
    typeof auditJson.advisories === "object" &&
    !Array.isArray(auditJson.advisories)
  ) {
    return Object.entries(auditJson.advisories).map(([id, advisory]) => {
      if (!advisory || typeof advisory !== "object" || Array.isArray(advisory)) {
        throw new Error(`npm legacy advisory ${id} has an invalid shape`);
      }
      if (
        !severities.has(advisory.severity) ||
        typeof advisory.module_name !== "string" ||
        !advisory.module_name.trim()
      ) {
        throw new Error(`npm legacy advisory ${id} has an invalid package name or severity`);
      }
      return {
        packageName: advisory.module_name,
        severity: advisory.severity,
        isDirect: false,
        title: advisory.title,
        url: advisory.url,
        id
      };
    });
  }
  throw new Error("npm audit returned an unknown or incomplete report format");
}

function checkTierCompleteness(rootDir) {
  const runtimePkg = readJson(rootDir, BUNDLE_PATHS.runtimePkg);
  const { byName } = readTierRegistry(rootDir);
  const staging = readStagingVersions(rootDir);
  /** @type {string[]} */
  const errors = [];
  for (const name of Object.keys(staging)) {
    if (!byName.has(name)) {
      errors.push(`missing tier registry entry for ${name}`);
    }
  }
  for (const name of listBundledDirectPackageNames(runtimePkg)) {
    if (!byName.has(name)) {
      errors.push(`missing tier registry entry for bundled direct package ${name}`);
    }
  }
  return errors;
}

function checkNodeFreshness(pin) {
  /** @type {string[]} */
  const advisories = [];
  const pinned = parseNodeMajorMinor(pin.node?.version);
  const host = parseNodeMajorMinor(process.version);
  if (!pinned || !host) return advisories;
  // The shipped binary is the pinned one; the host only matters where the
  // Tauri sidecar compiles native addons with it (ABI per major).
  if (host.major !== pinned.major) {
    advisories.push(
      `build host Node ${process.version} is not the pinned bundle major ${pin.node.version} — native addons in the Tauri sidecar would target the wrong ABI`
    );
  }
  return advisories;
}

/** @returns {Promise<string[]>} */
async function checkEngineFreshness() {
  const pin = readJson(root, "scripts/llama-cpp-pin.json");
  try {
    return staleEnginePin(pin, await fetchSecurityAdvisories(pin.repo), Date.now()).map(
      (reason) =>
        `bundled llama.cpp ${pin.tag} ${reason} — run: npm run llama-cpp:update-pin (a fix from the last days needs its tag: -- <tag>)`
    );
  } catch (err) {
    return [`llama.cpp check failed: ${err instanceof Error ? err.message : String(err)}`];
  }
}

async function main() {
  const options = parseArgs(process.argv);
  /** @type {string[]} */
  const errors = [];
  /** @type {string[]} */
  const warnings = [];

  if (!existsSync(path.join(root, BUNDLE_PATHS.bundleLock))) {
    errors.push(`${BUNDLE_PATHS.bundleLock} missing — run Phase 0 lock generation`);
  }
  if (!existsSync(path.join(root, BUNDLE_PATHS.tiers))) {
    errors.push(`${BUNDLE_PATHS.tiers} missing`);
  }

  const pinPath = path.join(root, BUNDLE_PATHS.pin);
  let pin = readJsonIfExists(root, BUNDLE_PATHS.pin);
  if (!pin) {
    errors.push(`${BUNDLE_PATHS.pin} missing — run: npm run bundle:sync-pin`);
  }

  errors.push(...checkTierCompleteness(root));
  if (existsSync(path.join(root, BUNDLE_PATHS.bundleLock))) {
    const lockDrift = compareBundleLockManifest(
      readJson(root, BUNDLE_PATHS.runtimePkg),
      readJson(root, BUNDLE_PATHS.bundleLock)
    );
    errors.push(...lockDrift);
    if (lockDrift.length > 0) {
      errors.push("staging lock is stale — run: npm run bundle:update-deps -- --lock-only");
    }
  }

  if (pin) {
    const stagingVersions = readStagingVersions(root);
    errors.push(...comparePinDrift(pin, stagingVersions));
    if (!options.skipReleaseFreshness) {
      warnings.push(...checkNodeFreshness(pin));
      try {
        const missed = missedNodeSecurityReleases(pin.node.version, await fetchNodeReleases());
        if (missed.length > 0) {
          errors.push(
            `bundled Node ${pin.node.version} misses security release(s) ${missed.join(", ")}`
          );
        }
      } catch (err) {
        errors.push(
          `Node release check failed: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
  }

  if (!options.skipReleaseFreshness) errors.push(...(await checkEngineFreshness()));

  if (!options.skipAudit) {
    const runtimePkg = readJson(root, BUNDLE_PATHS.runtimePkg);
    const directNames = new Set(listBundledDirectPackageNames(runtimePkg));
    const baseline = options.auditFixture
      ? { packages: {} }
      : (readJsonIfExists(root, BUNDLE_PATHS.auditBaseline) ?? { packages: {} });
    const stage = options.auditFixture ? null : buildLiveAuditStage(root);
    try {
      const auditJson = options.auditFixture
        ? JSON.parse(readFileSync(options.auditFixture, "utf8"))
        : runLiveStageAudit(stage);
      const { critical, high, transitive, prodDependencyCount } = auditViolations(
        auditJson,
        directNames,
        options
      );
      // Dead-audit sanity: an audit that saw no prod packages proves nothing
      // (root/lock mismatch class) — fail instead of silently passing.
      if (prodDependencyCount === 0) {
        errors.push(
          "npm audit observed 0 production dependencies — audit stage is not wired to the bundle tree (dead audit); refusing to pass"
        );
      }
      const accepted = baseline.packages ?? {};
      const isAccepted = (line) => {
        const name = line.split(":")[0]?.trim() ?? "";
        return accepted[name] != null;
      };
      errors.push(
        ...critical.filter((l) => !isAccepted(l)).map((l) => `critical CVE in bundled deps: ${l}`)
      );
      errors.push(
        ...high.filter((l) => !isAccepted(l)).map((l) => `high CVE in bundled direct deps: ${l}`)
      );
      errors.push(
        ...transitive
          .filter((l) => !isAccepted(l))
          .map((l) => `high/critical CVE in bundled transitive deps: ${l}`)
      );
      if (!options.auditFixture) {
        errors.push(...staleBaselineEntries(auditJson, accepted, npmLatestIsAffected));
      }
      const acceptedLines = [...critical, ...high, ...transitive].filter(isAccepted);
      for (const line of acceptedLines) {
        const note = accepted[line.split(":")[0]?.trim() ?? ""];
        warnings.push(`accepted advisory: ${line}${note ? ` — ${note}` : ""}`);
      }
    } catch (err) {
      errors.push(`npm audit failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      if (stage) rmSync(stage, { recursive: true, force: true });
    }
  }

  for (const warn of warnings) console.warn(`warn: ${warn}`);

  if (errors.length > 0) fail(errors);

  console.log("bundle freshness check passed.");
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (entry.endsWith("check-bundle-freshness.mjs")) {
  await main();
}

export { auditViolations, checkTierCompleteness, comparePinDrift };
