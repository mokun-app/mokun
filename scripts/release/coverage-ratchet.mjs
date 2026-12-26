/**
 * Phase 4 — coverage no-regression ratchet against a measured baseline.
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const BASELINE_PATH = path.join(ROOT, "scripts/release/coverage-baseline.json");
const SUMMARY_PATH = path.join(ROOT, "coverage/coverage-summary.json");

/** Percentage points of tolerance below the measured baseline. */
const TOLERANCE = 1.0;

export const CRITICAL_FILES = [
  "packages/runtime/src/agent/permission/permission-ask-policy.ts",
  "packages/runtime/src/permissions/permission-resolution.ts",
  "packages/runtime/src/tools/shell/shell-safety-policy.ts",
  "packages/runtime/src/tools/shell/shell-secret-exposure.ts",
  "packages/runtime/src/tools/shell/shell-target-scope.ts",
  "packages/runtime/src/tools/shell/shell-allowlist-policy.ts",
  "packages/runtime/src/permissions/policy-engine.ts",
  "packages/runtime/src/utils/unknown-error.ts",
  "packages/runtime/src/utils/storage-kit.ts",
  "packages/runtime/src/agent/workplan/store.ts",
  "packages/runtime/src/ipc/parameter-validation.ts"
];

export const CRITICAL_COVERAGE_TESTS = [
  "packages/runtime/src/agent/permission/permission-ask-policy.test.ts",
  "packages/runtime/src/permissions/permission-resolution.test.ts",
  "packages/runtime/src/utils/unknown-error.test.ts",
  "packages/runtime/src/tools/shell/shell-safety-policy.test.ts",
  "packages/runtime/src/tools/shell/shell-allowlist-policy.test.ts",
  "packages/runtime/src/permissions/policy-engine.test.ts",
  "packages/host/src/headless-permission.contract.test.ts",
  "packages/host/src/gui-server.permissions.test.ts",
  "packages/runtime/src/utils/storage-kit.test.ts",
  "packages/runtime/src/utils/storage-kit.failures.test.ts",
  "packages/runtime/src/agent/workplan/store.test.ts",
  "packages/runtime/src/ipc/protocol.test.ts",
  "packages/runtime/src/ipc/parameter-validation.test.ts"
];

function runCoverage() {
  const startedAt = Date.now();
  const result = spawnSync("npx", ["vitest", "run", "--coverage", ...CRITICAL_COVERAGE_TESTS], {
    cwd: ROOT,
    encoding: "utf8",
    env: process.env,
    maxBuffer: 32 * 1024 * 1024
  });
  if (result.status !== 0) {
    console.error(result.stdout);
    console.error(result.stderr);
    throw new Error("coverage suite failed");
  }
  return startedAt;
}

export function readCoverageSummary(summaryPath = SUMMARY_PATH, runStartedAt = 0) {
  if (!existsSync(summaryPath)) {
    throw new Error(`missing ${summaryPath}`);
  }
  const modifiedAt = statSync(summaryPath).mtimeMs;
  if (runStartedAt > 0 && modifiedAt < runStartedAt - 1000) {
    throw new Error(`stale coverage summary: ${summaryPath}`);
  }
  let summary;
  try {
    summary = JSON.parse(readFileSync(summaryPath, "utf8"));
  } catch (error) {
    throw new Error(`invalid coverage summary: ${summaryPath}`, { cause: error });
  }
  if (!summary || typeof summary !== "object" || Array.isArray(summary)) {
    throw new Error(`invalid coverage summary shape: ${summaryPath}`);
  }
  return summary;
}

function readMetric(row, file, metric) {
  const value = row?.[metric]?.pct;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100) {
    throw new Error(`invalid ${metric} coverage for ${file}`);
  }
  return value;
}

export function extractCritical(summary) {
  /** @type {Record<string, { lines: number; branches: number; functions: number }>} */
  const critical = {};
  for (const file of CRITICAL_FILES) {
    const abs = path.join(ROOT, file);
    const row = summary[abs] ?? summary[file];
    if (!row) {
      throw new Error(`missing coverage row for ${file}`);
    }
    critical[file] = {
      lines: readMetric(row, file, "lines"),
      branches: readMetric(row, file, "branches"),
      functions: readMetric(row, file, "functions")
    };
  }
  const total = summary.total ?? {};
  return {
    total: {
      lines: readMetric(total, "instrumented scope", "lines"),
      branches: readMetric(total, "instrumented scope", "branches"),
      functions: readMetric(total, "instrumented scope", "functions")
    },
    critical,
    tolerancePercent: TOLERANCE
  };
}

function gitMetadata() {
  const revision = spawnSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" });
  const status = spawnSync("git", ["status", "--porcelain"], { cwd: ROOT, encoding: "utf8" });
  return {
    revision: revision.status === 0 ? revision.stdout.trim() : "unknown",
    dirty: status.status === 0 ? status.stdout.trim().length > 0 : null
  };
}

export function buildCoverageArtifact(measured, metadata = {}) {
  return {
    schemaVersion: 2,
    mode: metadata.mode ?? "ratchet",
    generatedAt: metadata.generatedAt ?? new Date().toISOString(),
    repository: {
      revision: metadata.revision ?? "unknown",
      dirty: metadata.dirty ?? null
    },
    scope: {
      kind: "critical-subset",
      provider: "v8",
      testFiles: [...CRITICAL_COVERAGE_TESTS],
      sourceFiles: [...CRITICAL_FILES],
      totalsAreNotProjectWide: true
    },
    ...measured
  };
}

function main() {
  const writeBaseline = process.argv.includes("--write-baseline");
  const runStartedAt = runCoverage();
  const measured = extractCritical(readCoverageSummary(SUMMARY_PATH, runStartedAt));
  const artifact = buildCoverageArtifact(measured, {
    mode: writeBaseline ? "baseline" : "ratchet",
    ...gitMetadata()
  });

  if (writeBaseline) {
    mkdirSync(path.dirname(BASELINE_PATH), { recursive: true });
    writeFileSync(BASELINE_PATH, `${JSON.stringify(artifact, null, 2)}\n`, "utf8");
    console.log(`Wrote ${BASELINE_PATH}`);
    console.log(JSON.stringify(artifact.critical, null, 2));
    return;
  }

  const baseline = JSON.parse(readFileSync(BASELINE_PATH, "utf8"));
  if (baseline.schemaVersion !== 2 || baseline.scope?.kind !== "critical-subset") {
    throw new Error(`stale or incompatible coverage baseline: ${BASELINE_PATH}`);
  }
  const regressions = [];
  for (const file of CRITICAL_FILES) {
    const current = artifact.critical[file];
    const allowed = baseline.critical?.[file];
    if (!allowed || !current) {
      regressions.push(`${file}: missing coverage row`);
      continue;
    }
    for (const metric of ["lines", "branches", "functions"]) {
      const floor = Math.max(0, (allowed[metric] ?? 0) - TOLERANCE);
      if ((current[metric] ?? 0) + 1e-9 < floor) {
        regressions.push(
          `${file} ${metric}: ${current[metric]} < floor ${floor} (baseline ${allowed[metric]} − ${TOLERANCE})`
        );
      }
    }
  }

  console.log(JSON.stringify({ regressions, critical: artifact.critical }, null, 2));
  if (regressions.length > 0) {
    for (const line of regressions) console.error(`coverage ratchet fail: ${line}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
