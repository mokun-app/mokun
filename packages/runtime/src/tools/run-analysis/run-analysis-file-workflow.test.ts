import { existsSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runAnalysis } from "./run-analysis.js";
import { resolveBundledPython } from "./run-analysis-python.js";
import { handleAnalysisTool } from "../definitions/handlers/analysis-tool-handlers.js";
import { ANALYSIS_TOOLS } from "../definitions/analysis-tools.js";
import { compactToolDefinitions } from "../../agent/compact-tool-schemas.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const python = resolveBundledPython();
const hasPandas =
  python && spawnSync(python.pythonBin, ["-I", "-c", "import pandas, numpy"]).status === 0;
const dirs: string[] = [];
function fixture(name: string, body: string | Buffer): { filePath: string; workspaceRoot: string } {
  const workspaceRoot = makeTempDirSync("mokun-analysis-workflow-");
  dirs.push(workspaceRoot);
  const filePath = path.join(workspaceRoot, name);
  writeFileSync(filePath, body);
  return { filePath, workspaceRoot };
}
afterEach(() => {
  vi.unstubAllEnvs();
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

it.each([false, true])("offers inspection without required code (compact=%s)", (compact) => {
  const tool = (compact ? compactToolDefinitions(ANALYSIS_TOOLS) : ANALYSIS_TOOLS)[0]!;
  expect(tool.function.parameters).toMatchObject({ required: [] });
  expect(tool.function.parameters).toMatchObject({
    properties: { files: { type: "array", items: { type: "string" } } }
  });
  expect(tool.function.description).toMatch(/omit code|without code/i);
});

it("inspects attachments even without a Python runtime and discloses the chosen file", async () => {
  vi.stubEnv("MOKUN_ANALYSIS_PYTHON", "/nonexistent/mokun-python");
  const f = fixture("data.csv", "name,amount\nA,5\nB,7\n");
  const result = JSON.parse(
    (await handleAnalysisTool(
      "run_analysis",
      {},
      {
        workspaceRoot: f.workspaceRoot,
        getLatestAttachmentDocumentPath: () => f.filePath
      }
    ))!
  );
  expect(result).toMatchObject({
    success: true,
    analyzedFile: "data.csv",
    result: {
      rowCount: 2,
      columns: ["name", "amount"],
      sample: [
        { name: "A", amount: "5" },
        { name: "B", amount: "7" }
      ]
    }
  });
});

it("analyzes all current document attachments independently", async () => {
  vi.stubEnv("MOKUN_ANALYSIS_PYTHON", "/nonexistent/mokun-python");
  const first = fixture("first.csv", "name,amount\nA,5\n");
  const secondPath = path.join(first.workspaceRoot, "second.csv");
  writeFileSync(secondPath, "name,amount\nB,7\n");

  const result = JSON.parse(
    (await handleAnalysisTool(
      "run_analysis",
      {},
      {
        workspaceRoot: first.workspaceRoot,
        getAttachmentDocumentPaths: () => [first.filePath, secondPath]
      }
    ))!
  );

  expect(result).toMatchObject({
    success: true,
    fileCount: 2,
    files: [
      { success: true, analyzedFile: "first.csv", result: { rowCount: 1 } },
      { success: true, analyzedFile: "second.csv", result: { rowCount: 1 } }
    ]
  });
});

it("recovers a stale missing path to the current attachment", async () => {
  const f = fixture("current.csv", "name,amount\nA,5\nB,7\n");
  const result = JSON.parse(
    (await handleAnalysisTool(
      "run_analysis",
      { file: "uploads/old-chat/stale.csv" },
      {
        workspaceRoot: f.workspaceRoot,
        getLatestAttachmentDocumentPath: () => f.filePath
      }
    ))!
  );

  expect(result).toMatchObject({
    success: true,
    analyzedFile: "current.csv",
    note: expect.stringContaining("was not found")
  });
});

it("does not guess among multiple current attachments for a stale explicit path", async () => {
  const f = fixture("first.csv", "name,amount\nA,5\n");
  const secondPath = path.join(f.workspaceRoot, "second.csv");
  writeFileSync(secondPath, "name,amount\nB,7\n");

  const result = JSON.parse(
    (await handleAnalysisTool(
      "run_analysis",
      { file: "uploads/old-chat/stale.csv" },
      {
        workspaceRoot: f.workspaceRoot,
        getAttachmentDocumentPaths: () => [f.filePath, secondPath]
      }
    ))!
  );

  expect(result).toMatchObject({
    success: false,
    analyzedFile: "uploads/old-chat/stale.csv",
    error: expect.stringContaining("Could not read")
  });
  expect(result.note).toBeUndefined();
});

it("rejects attachment batches above the declared file cap without truncating them", async () => {
  const f = fixture("first.csv", "name,amount\nA,5\n");
  const result = JSON.parse(
    (await handleAnalysisTool(
      "run_analysis",
      {},
      {
        workspaceRoot: f.workspaceRoot,
        getAttachmentDocumentPaths: () =>
          Array.from({ length: 33 }, (_, index) => path.join(f.workspaceRoot, `${index}.csv`))
      }
    ))!
  );
  expect(result).toMatchObject({ success: false, error: expect.stringContaining("at most 32") });
});
it("checkpoints output_file through the existing handler write boundary", async () => {
  vi.stubEnv("MOKUN_ANALYSIS_PYTHON", "/nonexistent/mokun-python");
  const f = fixture("data.csv", "name,amount\nA,5\n");
  const checkpoints: string[] = [];
  const result = JSON.parse(
    (await handleAnalysisTool(
      "run_analysis",
      {
        file: "data.csv",
        code: 'result = {"rows": rows.length}',
        output_file: "artifacts/report.json"
      },
      {
        workspaceRoot: f.workspaceRoot,
        checkpointManager: { recordBeforeWrite: (relativePath) => checkpoints.push(relativePath) }
      }
    ))!
  );
  expect(result).toMatchObject({
    success: true,
    outputFile: "artifacts/report.json",
    script: "artifacts/scripts/report.py"
  });
  // The program that wrote the data file is kept beside it, checkpointed like the data.
  expect(checkpoints).toEqual(["artifacts/report.json", "artifacts/scripts/report.py"]);
});

it("does not checkpoint output_file when analysis fails before writing", async () => {
  vi.stubEnv("MOKUN_ANALYSIS_PYTHON", "/nonexistent/mokun-python");
  const f = fixture("data.csv", "name,amount\nA,5\n");
  const checkpoints: string[] = [];
  const result = JSON.parse(
    (await handleAnalysisTool(
      "run_analysis",
      { file: "data.csv", code: "result = missing_name", output_file: "artifacts/report.json" },
      {
        workspaceRoot: f.workspaceRoot,
        checkpointManager: { recordBeforeWrite: (relativePath) => checkpoints.push(relativePath) }
      }
    ))!
  );
  expect(result.success).toBe(false);
  expect(checkpoints).toEqual([]);
});

it.each([
  { output: "header-only.csv", code: 'return "name,amount\\n";', message: "at least one data row" },
  { output: "broken.json", code: 'return "{broken";', message: "not valid .json" }
])(
  "rejects invalid materialized output $output before checkpoint/write",
  async ({ output, code, message }) => {
    vi.stubEnv("MOKUN_ANALYSIS_PYTHON", "/nonexistent/mokun-python");
    const f = fixture("data.csv", "name,amount\nA,5\n");
    const checkpoints: string[] = [];
    const outputPath = path.join(f.workspaceRoot, output);
    const result = await runAnalysis({
      filePath: f.filePath,
      code,
      outputFile: outputPath,
      beforeOutputWrite: () => checkpoints.push(output)
    });
    expect(result).toMatchObject({ success: false, error: expect.stringContaining(message) });
    expect(checkpoints).toEqual([]);
  }
);

it("keeps the result when output_file names a format it cannot hold", async () => {
  vi.stubEnv("MOKUN_ANALYSIS_PYTHON", "/nonexistent/mokun-python");
  const f = fixture("data.csv", "name,amount\nA,5\n");
  const checkpoints: string[] = [];
  const outputPath = path.join(f.workspaceRoot, "analysis.py");
  const result = await runAnalysis({
    filePath: f.filePath,
    code: "return 5 + 7;",
    outputFile: outputPath,
    beforeOutputWrite: () => checkpoints.push("analysis.py")
  });
  expect(result).toMatchObject({
    success: true,
    result: 12,
    warning: expect.stringContaining("analysis.py was not written")
  });
  expect(result.outputFile).toBeUndefined();
  expect(existsSync(outputPath)).toBe(false);
  expect(checkpoints).toEqual([]);
});

it("returns actionable missing-file errors rather than throwing", async () => {
  expect(await runAnalysis({})).toMatchObject({ success: false });
  expect(await runAnalysis({ filePath: "/nonexistent/mokun-data.csv" })).toMatchObject({
    success: false,
    error: expect.stringContaining("Could not read")
  });
});

it("still rejects paths outside the workspace for code-free inspection", async () => {
  const f = fixture("data.csv", "x\n1\n");
  const result = JSON.parse(
    (await handleAnalysisTool("run_analysis", { file: "../outside.csv" }, f))!
  );
  expect(result).toMatchObject({ success: false, error: expect.stringContaining("escapes") });
});

it("rejects an in-workspace input symlink that resolves outside the workspace", async () => {
  const inside = fixture("inside.csv", "x\n1\n");
  const outside = fixture("secret.csv", "secret\nvalue\n");
  const link = path.join(inside.workspaceRoot, "linked.csv");
  symlinkSync(outside.filePath, link);

  const result = JSON.parse(
    (await handleAnalysisTool("run_analysis", { file: "linked.csv" }, inside))!
  );
  expect(result).toMatchObject({ success: false, error: expect.stringContaining("escapes") });
});

it("rejects an output path whose existing parent symlink escapes the workspace", async () => {
  const source = fixture("data.csv", "x\n1\n");
  const outside = fixture("sentinel.txt", "keep");
  const linkedDir = path.join(source.workspaceRoot, "artifacts");
  symlinkSync(outside.workspaceRoot, linkedDir);

  const result = JSON.parse(
    (await handleAnalysisTool(
      "run_analysis",
      { file: "data.csv", code: "return { ok: true };", output_file: "artifacts/out.json" },
      source
    ))!
  );
  expect(result).toMatchObject({ success: false, error: expect.stringContaining("escapes") });
});

describe.skipIf(!hasPandas)("file-first Python workflow", () => {
  it("loads a legacy-encoded export once and computes directly over decimal-comma amounts", async () => {
    const f = fixture(
      "data.csv",
      Buffer.from(
        "Export;2026\nOwner;Example\n\nDate;Empfänger;Amount;Currency;Currency\n03.09.2026;Überweisung;-12,50;EUR;EUR\n02.09.2026;Credit;1.250,00;EUR;EUR\n",
        "latin1"
      )
    );
    const overview = await runAnalysis({ filePath: f.filePath });
    expect(overview).toMatchObject({
      success: true,
      result: {
        rowCount: 2,
        columns: ["Date", "Empfänger", "Amount", "Currency", "Currency_2"],
        numericSummary: { Amount: { sum: 1237.5, min: -12.5, max: 1250 } },
        // The overview names the parsed frame so code computes on it instead of re-reading the file.
        use: expect.stringMatching(/^In code, df \(also dfs\["data"\]\) holds this table/)
      }
    });
    const calculation = await runAnalysis({ filePath: f.filePath, code: 'df["Amount"].sum()' });
    expect(calculation).toMatchObject({ success: true, result: 1237.5 });
  });

  it("provides pd, np and json, preserves raw rows, and leaves dates/identifiers/ambiguous numbers unchanged", async () => {
    const f = fixture(
      "data.csv",
      "id;amount;ambiguous;date\n001;1,25;1,234;03.09.2026\n002;2,75;2,345;04.09.2026\n"
    );
    const result = await runAnalysis({
      filePath: f.filePath,
      code: `
result = {"sum": np.sum(df["amount"]), "month": pd.to_datetime(df["date"], format="%d.%m.%Y").dt.month.tolist(),
"ids": df["id"].tolist(), "raw": rows[0]["amount"], "ambiguous": df["ambiguous"].tolist(), "json": json.loads("true")}
`
    });
    expect(result).toMatchObject({
      success: true,
      result: {
        sum: 4,
        month: [9, 9],
        ids: ["001", "002"],
        raw: "1,25",
        ambiguous: ["1,234", "2,345"],
        json: true
      }
    });
  });

  it("loads all JSONL fields as df without manual parsing", async () => {
    const f = fixture("data.jsonl", '{"amount":2}\n{"amount":3,"extra":"present"}\n');
    expect(
      await runAnalysis({
        filePath: f.filePath,
        code: 'result = {"total": df["amount"].sum(), "extra": df.iloc[1]["extra"]}'
      })
    ).toMatchObject({ success: true, result: { total: 5, extra: "present" } });
  });

  it("does not truncate text inputs before computation", async () => {
    const text = "x".repeat(2_000_001) + "THE_END";
    const f = fixture("data.txt", text);
    expect(
      await runAnalysis({
        filePath: f.filePath,
        code: 'result = {"length": len(file_text), "end": file_text[-7:]}'
      })
    ).toMatchObject({ success: true, result: { length: text.length, end: "THE_END" } });
  });

  it("keeps header-only tables usable and returns diagnostic output on errors", async () => {
    const f = fixture("empty.csv", "name,amount\n");
    expect(await runAnalysis({ filePath: f.filePath, code: "len(df)" })).toMatchObject({
      success: true,
      result: 0
    });
    expect(
      await runAnalysis({ filePath: f.filePath, code: "print(columns)\nresult = missing_name" })
    ).toMatchObject({ success: false, logs: ["['name', 'amount']"] });
  });

  it("keeps sandbox calls isolated and gives explicit result precedence over a trailing print", async () => {
    expect(await runAnalysis({ code: 'result = 7\nprint("ok")' })).toMatchObject({
      success: true,
      result: 7,
      logs: ["ok"]
    });
    expect(await runAnalysis({ code: "result = previous_result" })).toMatchObject({
      success: false
    });
    expect(await runAnalysis({ code: 'open("/etc/passwd")' })).toMatchObject({ success: false });
  });
});
