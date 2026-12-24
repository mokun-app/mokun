import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";

import { runAnalysis } from "./run-analysis.js";
import { resolveBundledPython } from "./run-analysis-python.js";
import { handleAnalysisTool } from "../definitions/handlers/analysis-tool-handlers.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const python = resolveBundledPython();
const hasPandas =
  python && spawnSync(python.pythonBin, ["-I", "-c", "import pandas, numpy"]).status === 0;
const dirs: string[] = [];
function fixture(
  name: string,
  body: string | Buffer
): {
  filePath: string;
  workspaceRoot: string;
} {
  const workspaceRoot = makeTempDirSync("mokun-analysis-xlsx-");
  dirs.push(workspaceRoot);
  const filePath = path.join(workspaceRoot, name);
  writeFileSync(filePath, body);
  return { filePath, workspaceRoot };
}
afterEach(() => {
  vi.unstubAllEnvs();
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

describe("run_analysis .xlsx output_file (host-rendered)", () => {
  it("renders a JS-engine record result into a real workbook", async () => {
    vi.stubEnv("MOKUN_ANALYSIS_PYTHON", "/nonexistent/mokun-python");
    const f = fixture("umsatz.csv", "region;amount\nNord;100\nSüd;250\n");
    const outRel = "artifacts/summary.xlsx";
    const result = await runAnalysis({
      filePath: f.filePath,
      code: "return rows.map(r => ({region: r.region, amount: Number(r.amount)}))",
      outputFile: path.join(f.workspaceRoot, outRel),
      outputFileRel: outRel
    });
    expect(result.success).toBe(true);
    expect(result.xlsx).toMatchObject({ format: "xlsx", sheet: "summary", rows: 2, columns: 2 });
    expect(existsSync(path.join(f.workspaceRoot, outRel))).toBe(true);
  });

  it("falls back to the actionable not-tabular error", async () => {
    vi.stubEnv("MOKUN_ANALYSIS_PYTHON", "/nonexistent/mokun-python");
    const f = fixture("data.csv", "name,amount\nA,5\n");
    const result = await runAnalysis({
      filePath: f.filePath,
      code: 'return {"summary": "ok"}',
      outputFile: path.join(f.workspaceRoot, "artifacts/summary.xlsx")
    });
    expect(result.success).toBe(false);
    expect(result.error).toContain("not a table");
    expect(result.error).toContain(".csv/.json");
  });
});

describe.skipIf(!hasPandas)("run_analysis .xlsx output_file with python engine", () => {
  it("renders the pandas result host-side without widening the sandbox", async () => {
    const f = fixture("umsatz.csv", "region;amount\nNord;100\nSüd;250\nNord;50\n");
    const outRel = "artifacts/umsatz-summary.xlsx";
    const result = await runAnalysis({
      filePath: f.filePath,
      code: 'result = df.groupby("region", as_index=False)["amount"].sum().to_dict(orient="records")',
      outputFile: path.join(f.workspaceRoot, outRel),
      outputFileRel: outRel
    });
    expect(result.success).toBe(true);
    expect(result.xlsx).toMatchObject({ format: "xlsx", sheet: "umsatz-summary", rows: 2 });
    // The workbook exists and is a real zip (xlsx container), not JSON text.
    const bytes = readFileSync(path.join(f.workspaceRoot, outRel));
    expect(bytes.subarray(0, 2).toString()).toBe("PK");
  });
});

it("checkpoints xlsx output through the handler write boundary", async () => {
  vi.stubEnv("MOKUN_ANALYSIS_PYTHON", "/nonexistent/mokun-python");
  const f = fixture("data.csv", "name,amount\nA,5\n");
  const checkpoints: string[] = [];
  const result = JSON.parse(
    (await handleAnalysisTool(
      "run_analysis",
      {
        file: "data.csv",
        code: "return rows",
        output_file: "artifacts/report.xlsx"
      },
      {
        workspaceRoot: f.workspaceRoot,
        checkpointManager: { recordBeforeWrite: (p) => checkpoints.push(p) }
      }
    ))!
  ) as { success: boolean; xlsx?: unknown };
  expect(result.success).toBe(true);
  expect(result.xlsx).toBeDefined();
  expect(checkpoints).toEqual(["artifacts/report.xlsx", "artifacts/scripts/report.py"]);
});
