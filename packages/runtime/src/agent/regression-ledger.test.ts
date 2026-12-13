import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { runRegressionLedger } from "./regression-ledger.js";

function writeLedger(entries: unknown[]): string {
  const root = makeTempDirSync("regression-ledger-");
  mkdirSync(path.join(root, ".mokun"), { recursive: true });
  writeFileSync(path.join(root, ".mokun", "regressions.json"), JSON.stringify({ entries }));
  return root;
}

describe("regression ledger", () => {
  it("skips entries nothing can run instead of holding Done on them", async () => {
    const root = writeLedger([
      { id: "legacy-shell", label: "npm test", check: "shell", command: "npm test" },
      { id: "no-expr", label: "boots", check: "browser_evaluate" }
    ]);
    const report = await runRegressionLedger(root);
    expect(report.allPassed).toBe(true);
    expect(report.results.every((result) => result.skipped)).toBe(true);
  });

  it("passes an empty workspace", async () => {
    const report = await runRegressionLedger(makeTempDirSync("regression-ledger-empty-"));
    expect(report).toEqual({ entries: [], results: [], allPassed: true });
  });
});
