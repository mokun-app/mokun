import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import { handleAnalysisTool } from "../definitions/handlers/analysis-tool-handlers.js";
import { resolveBundledPython } from "./run-analysis-python.js";
import { dataFileForOutput } from "./run-analysis-plots.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const python = resolveBundledPython();
const hasPandas =
  python && spawnSync(python.pythonBin, ["-I", "-c", "import pandas, numpy"]).status === 0;
const dirs: string[] = [];
function workspace(): string {
  const root = makeTempDirSync("mokun-analysis-output-contract-");
  dirs.push(root);
  writeFileSync(
    path.join(root, "cafe.csv"),
    "tag,sorte,umsatz\nMo,Latte,12\nMo,Espresso,8\nDi,Latte,15\nDi,Espresso,9\n"
  );
  return root;
}
afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

async function run(root: string, args: Record<string, unknown>) {
  return JSON.parse(
    (await handleAnalysisTool(
      "run_analysis",
      { file: "cafe.csv", ...args },
      { workspaceRoot: root, sessionId: "harbor-7" }
    ))!
  ) as { success: boolean; error?: string; outputFile?: string; bytesWritten?: number };
}

// A long failed program is kept as a draft — the call that gets the next-step suffix.
const LONG = "# step\n".repeat(40);

const WRITES_PIVOT = [
  'pivot = df.pivot_table(index="tag", columns="sorte", values="umsatz", aggfunc="sum")',
  'pivot.to_csv(os.path.join(OUT_DIR, "cafe_pivot.csv"))',
  "print(pivot)"
].join("\n");

it("matches a written data file by slugged base name, else by sole extension", () => {
  const saved = [{ fileName: "a.json" }, { fileName: "cafe-pivot.csv" }, { fileName: "x.csv" }];
  expect(dataFileForOutput("artifacts/data/cafe_pivot.csv", saved)?.fileName).toBe(
    "cafe-pivot.csv"
  );
  expect(dataFileForOutput("out/other.csv", saved)).toBeUndefined();
  expect(dataFileForOutput("out/other.csv", saved.slice(0, 2))?.fileName).toBe("cafe-pivot.csv");
});

describe.skipIf(!hasPandas)("run_analysis output_file contract (bundled python)", () => {
  it("adopts the table the program wrote to OUT_DIR as the output_file", async () => {
    const root = workspace();
    const result = await run(root, {
      code: WRITES_PIVOT,
      output_file: "artifacts/data/cafe_pivot.csv"
    });
    expect(result).toMatchObject({ success: true, outputFile: "artifacts/data/cafe_pivot.csv" });
    const body = readFileSync(path.join(root, "artifacts/data/cafe_pivot.csv"), "utf8");
    expect(body).toContain("Espresso");
    expect(body.trim().split("\n")).toHaveLength(3);
  });

  it("names the contract miss without blaming a line when no table was written", async () => {
    const root = workspace();
    const result = await run(root, {
      code: `${LONG}print(df.groupby("tag")["umsatz"].sum())`,
      output_file: "artifacts/data/summe.csv"
    });
    expect(result.success).toBe(false);
    expect(result.error).toContain("output_file needs the table in `result`");
    expect(result.error).toContain("set no `result`");
    expect(result.error).toMatch(/saved as \.mokun\/tmp\/[^/]+\/draft\.py/);
    expect(result.error).not.toContain("failing line");
    expect(existsSync(path.join(root, "artifacts/data/summe.csv"))).toBe(false);
  });

  it("still names the failing line when the program raised", async () => {
    const root = workspace();
    const result = await run(root, { code: `${LONG}y = df["fehlt"]` });
    expect(result.success).toBe(false);
    expect(result.error).toContain("fix the failing line");
  });
});
