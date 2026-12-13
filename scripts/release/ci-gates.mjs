import { readFile, mkdir, writeFile } from "node:fs/promises";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";

/**
 * Compose required vs observe-only CI gates for release readiness.
 * JSON is machine truth; consumers must not treat observe-only metrics as pass.
 */

export const CI_GATE_SCHEMA_VERSION = 2;

/**
 * @typedef {"pass" | "fail" | "unknown" | "skipped"} GateStatus
 * @typedef {{
 *   id: string;
 *   title: string;
 *   required: boolean;
 *   status: GateStatus;
 *   detail: string;
 *   localCommand?: string;
 * }} CiGate
 */

/** @returns {CiGate[]} */
export function buildCiGates(input = {}) {
  const env = input.env ?? process.env;
  const quality = input.qualityEvidence ?? null;
  const evidence = { results: input.results ?? {}, candidate: input.candidate };

  /** @type {CiGate[]} */
  const gates = [
    gateFromEnv(
      {
        id: "node-check",
        title: "Node canonical gate (lint, format, typecheck, vitest)",
        required: true,
        envKey: "MOKUN_CHECK_PASSED",
        localCommand: "npm run check"
      },
      env,
      evidence
    ),
    gateFromEnv(
      {
        id: "node-build",
        title: "TypeScript workspace build",
        required: true,
        envKey: "MOKUN_BUILD_PASSED",
        localCommand: "npm run build"
      },
      env,
      evidence
    ),
    gateFromEnv(
      {
        id: "swift-macos",
        title: "macOS Mokun build and MokunTests",
        required: true,
        envKey: "MOKUN_SWIFT_MACOS_PASSED",
        localCommand: "npm run release:swift:ci"
      },
      env,
      evidence
    ),
    gateFromEnv(
      {
        id: "swift-gui-kit",
        title: "MokunGUIKit unit tests",
        required: true,
        envKey: "MOKUN_SWIFT_GUIKIT_PASSED",
        localCommand: "(cd packages/MokunGUIKit && swift test)"
      },
      env,
      evidence
    ),
    gateFromEnv(
      {
        id: "swift-companion",
        title: "Companion simulator build and contract/decode tests",
        required: true,
        envKey: "MOKUN_SWIFT_COMPANION_PASSED",
        localCommand:
          "npm run release:swift:ci  # companion: concrete iOS Simulator via scripts/release/swift-ci.sh"
      },
      env,
      evidence
    ),
    gateFromEnv(
      {
        id: "quality-artifact",
        title: "Quality evidence artifact generation",
        required: true,
        envKey: "MOKUN_QUALITY_ARTIFACT_PASSED",
        localCommand: "npm run release:quality:artifact"
      },
      env,
      evidence
    ),
    gateFromEnv(
      {
        id: "bundle-freshness",
        title: "Bundled dependency freshness (pin + CVE audit)",
        required: true,
        envKey: "MOKUN_BUNDLE_FRESHNESS_PASSED",
        localCommand: "npm run release:bundle:freshness"
      },
      env,
      evidence
    ),
    gateFromEnv(
      {
        id: "signing-config",
        title: "Signing configuration for the selected release channel",
        required: true,
        envKey: "MOKUN_SIGNING_CONFIG_PASSED",
        localCommand: "npm run release:signing:check"
      },
      env,
      evidence
    )
  ];

  if (quality) {
    gates.push(
      observeGate({
        id: "lint-debt",
        title: "ESLint finding debt (observe-only until Phase 3 ratchet)",
        detail: describeLintDebt(quality)
      }),
      observeGate({
        id: "coverage",
        title: "TypeScript coverage baseline",
        detail:
          quality.testsAndCoverage?.coverage?.status === "ratcheted"
            ? `ratcheted (${quality.testsAndCoverage.coverage.commands?.noRegression ?? "npm run test:coverage:ratchet"})`
            : (quality.testsAndCoverage?.coverage?.status ?? "unknown")
      }),
      observeGate({
        id: "docs-links",
        title: "Broken internal markdown links",
        detail: `${quality.docs?.brokenRelativeLinks?.length ?? "?"} broken; inventory: docs-truth`
      }),
      observeGate({
        id: "open-ranges",
        title: "Open direct dependency ranges",
        detail: `${quality.dependencies?.openDirectRanges?.length ?? "?"} open; ratchet: npm run deps:open-range:ratchet`
      }),
      observeGate({
        id: "flake-rate",
        title: "Test flake rate",
        detail: quality.unknown?.find((item) => item.id === "flake-rate")?.reason ?? "unknown"
      })
    );
  }

  return gates;
}

/** @param {CiGate[]} gates */
export function summarizeCiGates(gates) {
  const required = gates.filter((gate) => gate.required);
  const blocking = required.filter((gate) => gate.status !== "pass");
  return {
    pass: blocking.length === 0,
    requiredPass: blocking.length === 0,
    requiredTotal: required.length,
    observeTotal: gates.length - required.length,
    blockingFailures: blocking.map((gate) => `${gate.title}: ${gate.detail}`)
  };
}

export async function loadQualityEvidence(workspaceRoot) {
  const qualityPath = path.join(workspaceRoot, "artifacts", "code-quality-evidence.json");
  try {
    const raw = await readFile(qualityPath, "utf8");
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function writeCiGatesArtifact(options = {}) {
  const workspaceRoot = options.workspaceRoot ?? process.cwd();
  const qualityEvidence = options.qualityEvidence ?? (await loadQualityEvidence(workspaceRoot));
  const candidate = options.candidate ?? (await releaseCandidate(workspaceRoot));
  const results = options.results ?? (await loadGateResults(workspaceRoot));
  const gates = buildCiGates({ env: options.env, qualityEvidence, candidate, results });
  const summary = summarizeCiGates(gates);
  const artifact = {
    schemaVersion: CI_GATE_SCHEMA_VERSION,
    candidate,
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    summary,
    gates
  };
  return artifact;
}

function producerCovers(spec, command) {
  if (!Array.isArray(command) || !command.every((part) => typeof part === "string")) return false;
  const invocation = command.join(" ");
  if (invocation === spec.localCommand) return true;
  if (invocation === "npm run release:prepare") {
    return [
      "node-check",
      "node-build",
      "bundle-freshness",
      "quality-artifact",
      "signing-config"
    ].includes(spec.id);
  }
  if (["bash scripts/release/swift-ci.sh", "npm run release:swift:ci"].includes(invocation)) {
    return ["swift-macos", "swift-gui-kit", "swift-companion"].includes(spec.id);
  }
  return false;
}

function gateFromEnv(spec, env, evidence) {
  const raw = env[spec.envKey];
  /** @type {GateStatus} */
  let status = "unknown";
  let detail = "not run in this environment";
  const result = evidence.results[spec.id];
  if (
    result &&
    evidence.candidate &&
    result.candidate === evidence.candidate &&
    producerCovers(spec, result.command) &&
    Number.isFinite(Date.parse(result.finishedAt))
  ) {
    status = result.exitCode === 0 && !result.signal ? "pass" : "fail";
    detail = `executed ${result.command.join(" ")}; exit=${result.exitCode}`;
  } else if (raw === "false") {
    status = "fail";
    detail = "reported failure";
  } else if (raw === "skipped") {
    status = "skipped";
    detail = "skipped by policy";
  }
  return {
    id: spec.id,
    title: spec.title,
    required: spec.required,
    status,
    detail,
    localCommand: spec.localCommand
  };
}

function observeGate(spec) {
  return {
    id: spec.id,
    title: spec.title,
    required: false,
    status: "unknown",
    detail: spec.detail
  };
}

function describeLintDebt(quality) {
  const anyCount = quality.typesAndLint?.explicitAny?.product;
  const emptyCatch = quality.errors?.unexplainedEmptyCatches?.product;
  return `productive explicit any=${anyCount ?? "unknown"}; unexplained empty catches=${emptyCatch ?? "unknown"}; lint ratchet deferred to Phase 3`;
}

/** Source identity covers HEAD, the dirty tracked diff, and untracked source inputs. */
export async function releaseCandidate(workspaceRoot) {
  const git = (args) =>
    execFileSync("git", args, { cwd: workspaceRoot, maxBuffer: 64 * 1024 * 1024 });
  const hash = createHash("sha256");
  hash.update(git(["rev-parse", "HEAD"]));
  hash.update(git(["diff", "HEAD", "--binary"]));
  const untracked = git(["ls-files", "--others", "--exclude-standard", "-z"])
    .toString()
    .split("\0")
    .filter(Boolean)
    .sort();
  for (const file of untracked) {
    hash
      .update(file)
      .update("\0")
      .update(await readFile(path.join(workspaceRoot, file)));
  }
  return hash.digest("hex");
}

async function loadGateResults(workspaceRoot) {
  try {
    return JSON.parse(
      await readFile(path.join(workspaceRoot, "artifacts/ci-gate-results.json"), "utf8")
    );
  } catch {
    return {};
  }
}

/** Existing CI owner records the real producer exit, never an advance pass flag. */
export async function runGateProducer(workspaceRoot, ids, command) {
  const known = new Map(
    buildCiGates()
      .filter((gate) => gate.required)
      .map((gate) => [gate.id, gate])
  );
  if (!ids.length || ids.some((id) => !known.has(id) || !producerCovers(known.get(id), command)))
    throw new Error("Unknown gate or mismatched producer command");
  const candidate = await releaseCandidate(workspaceRoot);
  const result = spawnSync(command[0], command.slice(1), {
    cwd: workspaceRoot,
    stdio: "inherit",
    env: process.env
  });
  const unchanged = candidate === (await releaseCandidate(workspaceRoot));
  const exitCode = unchanged && !result.error ? result.status : 1;
  const results = await loadGateResults(workspaceRoot);
  for (const id of ids)
    results[id] = {
      candidate,
      command,
      exitCode,
      signal: result.signal,
      finishedAt: new Date().toISOString()
    };
  await mkdir(path.join(workspaceRoot, "artifacts"), { recursive: true });
  await writeFile(
    path.join(workspaceRoot, "artifacts/ci-gate-results.json"),
    `${JSON.stringify(results, null, 2)}\n`
  );
  return exitCode ?? 1;
}

async function main() {
  const workspaceRoot = process.cwd();
  if (process.argv[2] === "run") {
    process.exitCode = await runGateProducer(
      workspaceRoot,
      (process.argv[3] ?? "").split(","),
      process.argv.slice(4)
    );
    return;
  }
  const artifactsDir = path.join(workspaceRoot, "artifacts");
  const artifact = await writeCiGatesArtifact({ workspaceRoot });
  await mkdir(artifactsDir, { recursive: true });
  const outPath = path.join(artifactsDir, "ci-gates.json");
  await writeFile(outPath, `${JSON.stringify(artifact, null, 2)}\n`, "utf8");
  console.log(`Wrote ${outPath}`);
  if (!artifact.summary.pass) {
    for (const failure of artifact.summary.blockingFailures) {
      console.error(`blocking: ${failure}`);
    }
    process.exitCode = 1;
  }
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (entry === fileURLToPath(import.meta.url)) {
  await main();
}
