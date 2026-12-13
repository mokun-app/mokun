import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import { runAnalysis } from "./run-analysis.js";
import { resolveBundledPython } from "./run-analysis-python.js";

const python = resolveBundledPython();
const hasPandas =
  python && spawnSync(python.pythonBin, ["-I", "-c", "import pandas, numpy"]).status === 0;
const dirs: string[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

/** One CSV column per case (two rows each); returns the coerced columns as Python sees them. */
async function coerced(
  columns: Record<string, [string, string]>
): Promise<Record<string, unknown>> {
  const workspaceRoot = makeTempDirSync("mokun-analysis-coerce-");
  dirs.push(workspaceRoot);
  const names = Object.keys(columns);
  const filePath = path.join(workspaceRoot, "figures.csv");
  const csv = [names, ...[0, 1].map((row) => names.map((name) => columns[name]![row]!))]
    .map((cells) => cells.join(";"))
    .join("\n");
  writeFileSync(filePath, csv, "utf8");
  const result = await runAnalysis({
    filePath,
    code: "result = {c: df[c].tolist() for c in df.columns}"
  });
  expect(result).toMatchObject({ success: true });
  return (result as { result: Record<string, unknown> }).result;
}

describe.skipIf(!hasPandas)("Python _coerce reads figures like numericCore", () => {
  it("strips currency, grouping and signs of every convention before the separator rules", async () => {
    const out = await coerced({
      lakh: ["₹ 1,23,456", "₹ 7,89,012.50"],
      swiss: ["1'234.50", "CHF 2'000.00"],
      nbsp: ["1 234,50 €", "2 500,00 €"],
      spaced: ["12 345.5", "1 000.25"],
      triangle: ["△1200", "▲7.5"],
      minus: ["−5", "– 12"],
      dollar: ["$12.50", "$7.25"],
      zloty: ["12,50 zł", "7,25 zł"],
      real: ["R$ 3,50", "R$ 4,75"],
      kroner: ["99 kr", "101 kr"],
      cjk: ["1250 円", "300 元"],
      arabic: ["١٢٣", "٤٥٦"],
      arabicDecimal: ["١٢٫٥", "٣٫٢"],
      thai: ["๑๒๓", "๔๕๖"],
      fullwidth: ["１２３", "４５６"]
    });
    expect(out).toEqual({
      lakh: [123456, 789012.5],
      swiss: [1234.5, 2000],
      nbsp: [1234.5, 2500],
      spaced: [12345.5, 1000.25],
      triangle: [-1200, -7.5],
      minus: [-5, -12],
      dollar: [12.5, 7.25],
      zloty: [12.5, 7.25],
      real: [3.5, 4.75],
      kroner: [99, 101],
      cjk: [1250, 300],
      arabic: [123, 456],
      arabicDecimal: [12.5, 3.2],
      thai: [123, 456],
      fullwidth: [123, 456]
    });
  });

  it("keeps German and English results exactly as before", async () => {
    const out = await coerced({
      german: ["1.250,00", "-12,50"],
      thousandsOnly: ["1.234.567", "2.345.678"],
      english: ["1.5", "2.25"],
      plain: ["12", "-7"],
      ids: ["001", "002"],
      dates: ["03.09.2026", "04.09.2026"],
      ambiguousComma: ["1,234", "2,345"],
      ambiguousDot: ["13.800", "4.350"],
      englishThousands: ["1,234.50", "2,000.25"],
      mixedText: ["abc", "12"],
      percent: ["12%", "7%"],
      isoDates: ["2026-09-03", "2026-09-04"]
    });
    expect(out).toEqual({
      german: [1250, -12.5],
      thousandsOnly: [1234567, 2345678],
      english: [1.5, 2.25],
      plain: [12, -7],
      ids: ["001", "002"],
      dates: ["03.09.2026", "04.09.2026"],
      ambiguousComma: ["1,234", "2,345"],
      ambiguousDot: ["13.800", "4.350"],
      englishThousands: ["1,234.50", "2,000.25"],
      mixedText: ["abc", "12"],
      percent: ["12%", "7%"],
      isoDates: ["2026-09-03", "2026-09-04"]
    });
  });

  it("still reports a dotted-groups column as ambiguous", async () => {
    const workspaceRoot = makeTempDirSync("mokun-analysis-coerce-");
    dirs.push(workspaceRoot);
    const filePath = path.join(workspaceRoot, "costs.csv");
    writeFileSync(filePath, "item;2025\nLicences;13.800\nHosting;4.350\n", "utf8");
    const overview = await runAnalysis({ filePath });
    expect(overview).toMatchObject({
      success: true,
      result: { ambiguousNumberColumns: ["2025"] }
    });
  });
});
