import { utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  CRITICAL_FILES,
  CRITICAL_COVERAGE_TESTS,
  buildCoverageArtifact,
  extractCritical,
  readCoverageSummary
} from "./coverage-ratchet.mjs";
import { makeTempDirSync } from "@mokun/core/test-support";

function metric(pct = 80) {
  return { lines: { pct }, branches: { pct }, functions: { pct } };
}

function validSummary() {
  return {
    total: metric(42),
    ...Object.fromEntries(CRITICAL_FILES.map((file) => [file, metric(80)]))
  };
}

describe("coverage ratchet evidence", () => {
  it("requires every critical source row instead of converting a missing row to zero", () => {
    const summary = validSummary();
    delete summary[CRITICAL_FILES.at(-1)];
    expect(() => extractCritical(summary)).toThrow(/missing coverage row/);
  });

  it("rejects malformed or stale summaries", () => {
    const directory = makeTempDirSync("mokun-coverage-");
    const summaryPath = path.join(directory, "coverage-summary.json");
    writeFileSync(summaryPath, "not json", "utf8");
    expect(() => readCoverageSummary(summaryPath)).toThrow(/invalid coverage summary/);

    writeFileSync(summaryPath, JSON.stringify(validSummary()), "utf8");
    const old = new Date(Date.now() - 60_000);
    utimesSync(summaryPath, old, old);
    expect(() => readCoverageSummary(summaryPath, Date.now())).toThrow(/stale coverage summary/);
  });

  it("records that the measured total is a critical subset", () => {
    const artifact = buildCoverageArtifact(extractCritical(validSummary()), {
      mode: "ratchet",
      revision: "abc123",
      dirty: true,
      generatedAt: "2026-09-08T00:00:00.000Z"
    });
    expect(artifact.scope.kind).toBe("critical-subset");
    expect(artifact.scope.totalsAreNotProjectWide).toBe(true);
    expect(artifact.scope.sourceFiles).toEqual(CRITICAL_FILES);
    expect(artifact.scope.testFiles).toEqual(CRITICAL_COVERAGE_TESTS);
    expect(artifact.repository).toEqual({ revision: "abc123", dirty: true });
  });
});
