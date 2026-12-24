/**
 * run_analysis over a cowork folder (Chat-Cowork-Folder-Parity Phase 6):
 * every sheet/document table is a named frame with its detected header and
 * per-row refs; many inputs share one sandbox; ambiguous German thousands
 * stay text; openpyxl gets read-only workbook bytes.
 */

import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { extractDocumentArtifact } from "../document/extract-artifact.js";
import { generateCoworkCorpus, type CoworkCorpus } from "../document/fixtures/cowork-corpus.js";
import { handleAnalysisTool } from "../definitions/handlers/analysis-tool-handlers.js";
import { assignTableNames, tablesFromArtifact } from "./run-analysis-tables.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const stagedResources = path.resolve(here, "../../../../swift-gui/Mokun/Resources");
const hasStagedPython = existsSync(path.join(stagedResources, "python", "bin", "python3"));

let corpus: CoworkCorpus;
beforeAll(async () => {
  corpus = await generateCoworkCorpus(await makeTempDir("mokun-analysis-cowork-"));
}, 60_000);

afterEach(() => {
  vi.unstubAllEnvs();
});

async function run(args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const output = await handleAnalysisTool("run_analysis", args, { workspaceRoot: corpus.root });
  return JSON.parse(output!) as Record<string, unknown>;
}

describe("analysis tables from the document plane", () => {
  it("shapes every sheet with its detected header, raw values and row refs", async () => {
    const artifact = await extractDocumentArtifact(corpus.files.xlsx);
    const tables = tablesFromArtifact(artifact, "Lizenzen.xlsx");
    expect(tables.map((t) => t.name)).toEqual(["Kosten", "Intern", "Plan_2026"]);
    const kosten = tables[0]!;
    expect(kosten.headerRow).toBe(3);
    expect(kosten.columns.slice(0, 3)).toEqual(["Posten", "2024", "2025"]);
    const lizenz = kosten.rows.findIndex((row) => row[0] === "Lizenzkosten");
    expect(kosten.rows[lizenz]!.slice(1, 3)).toEqual([12500, 13800]);
    expect(kosten.refs[lizenz]).toMatch(/^Lizenzen\.xlsx#Kosten!A5:[A-Z]5$/);
  });

  it("narrows by ref and honours a header override", async () => {
    const artifact = await extractDocumentArtifact(corpus.files.xlsx);
    const ranged = tablesFromArtifact(artifact, "Lizenzen.xlsx", {
      anchor: { kind: "range", sheet: "Kosten", range: "A3:C5" }
    });
    expect(ranged).toHaveLength(1);
    expect(ranged[0]!.columns).toEqual(["Posten", "2024", "2025"]);
    expect(ranged[0]!.rows).toHaveLength(2);
    const overridden = tablesFromArtifact(artifact, "Lizenzen.xlsx", {
      anchor: { kind: "range", sheet: "Kosten", range: "A:C" },
      headerRow: 4
    });
    // Labels come from the display text of the chosen header row.
    expect(overridden[0]!.columns[0]).toBe("Hardware");
    expect(overridden[0]!.rows[0]![0]).toBe("Lizenzkosten");
  });

  it("exposes PDF and slide tables and prefixes names across inputs", async () => {
    const pdf = tablesFromArtifact(await extractDocumentArtifact(corpus.files.pdf), "Bericht.pdf");
    expect(pdf[0]).toMatchObject({ name: "p1_t1", columns: ["Posten", "2024", "2025"] });
    const deck = tablesFromArtifact(await extractDocumentArtifact(corpus.files.pptx), "Deck.pptx");
    expect(deck.map((t) => t.name)).toContain("slide2_t1");
    const named = assignTableNames([
      { inputName: "bericht", tables: pdf },
      { inputName: "deck", tables: deck }
    ]);
    // One-table inputs take the input name; multi-table inputs prefix it.
    expect(named.map((t) => t.name)).toContain(pdf.length === 1 ? "bericht" : "bericht.p1_t1");
    expect(named.map((t) => t.name)).toContain(deck.length === 1 ? "deck" : "deck.slide2_t1");
  });
});

describe("run_analysis inputs (JS fallback engine)", () => {
  it("loads several refs into one sandbox as dfs with refs", async () => {
    vi.stubEnv("MOKUN_ANALYSIS_PYTHON", path.join(corpus.root, "no-python"));
    const result = await run({
      inputs: ["Lizenzen.xlsx#Kosten", { ref: "Bericht.pdf#p=1", name: "bericht" }],
      code: 'return { keys: Object.keys(dfs), lizenz: dfs["Lizenzen"].find(r => r.Posten === "Lizenzkosten"), ref: refs["Lizenzen"][1] };'
    });
    expect(result.success).toBe(true);
    const value = result.result as { keys: string[]; lizenz: Record<string, unknown>; ref: string };
    expect(value.keys).toEqual(["Lizenzen", "bericht"]);
    expect(value.lizenz).toMatchObject({ Posten: "Lizenzkosten", "2025": 13800 });
    expect(value.ref).toMatch(/^Lizenzen\.xlsx#Kosten!A5:/);
    expect(result.inputs).toEqual([
      { ref: "Lizenzen.xlsx#Kosten!A:XFD", file: "Lizenzen.xlsx" },
      { ref: "Bericht.pdf#p=1", file: "Bericht.pdf", name: "bericht" }
    ]);
  });

  it("fails closed for inputs outside the grants and rejects inputs + files", async () => {
    vi.stubEnv("MOKUN_ANALYSIS_PYTHON", path.join(corpus.root, "no-python"));
    expect(await run({ inputs: ["/etc/hosts"], code: "return 1;" })).toMatchObject({
      success: false,
      error: expect.stringContaining("escapes")
    });
    expect(
      await run({ inputs: ["Lizenzen.xlsx"], files: ["Bericht.pdf"], code: "return 1;" })
    ).toMatchObject({
      success: false,
      error: expect.stringContaining("not both")
    });
  });
});

describe.skipIf(!hasStagedPython)("run_analysis inputs (bundled Python)", () => {
  const usePython = () => vi.stubEnv("MOKUN_RESOURCES", stagedResources);

  it("profiles every frame and computes across files with row refs", async () => {
    usePython();
    const profile = await run({ file: "Lizenzen.xlsx" });
    const frames = (
      profile.result as { frames: Record<string, { headerRow?: number; firstRowRef?: string }> }
    ).frames;
    expect(Object.keys(frames)).toEqual(["Kosten", "Intern", "Plan_2026"]);
    expect(frames.Kosten).toMatchObject({
      headerRow: 3,
      firstRowRef: expect.stringMatching(/^Lizenzen\.xlsx#Kosten!A4:/)
    });

    const joined = await run({
      inputs: ["Lizenzen.xlsx#Kosten", "Bericht.pdf#p=1"],
      code: [
        'k = dfs["Lizenzen"]',
        'row = k[k["Posten"] == "Lizenzkosten"]',
        'b = dfs["Bericht"]',
        'pdf_2025 = pd.to_numeric(b["2025"].str.replace(".", "", regex=False))',
        'result = {"xlsx": float(row["2025"].iloc[0]), "pdf": int(pdf_2025.iloc[0]), "ref": row_refs(row)[0]}'
      ].join("\n")
    });
    expect(joined).toMatchObject({
      success: true,
      result: { xlsx: 13800, pdf: 13800, ref: expect.stringMatching(/^Lizenzen\.xlsx#Kosten!A5:/) }
    });
  }, 120_000);

  it("keeps ambiguous German thousands as text and says so", async () => {
    usePython();
    const profile = await run({ file: "Bericht.pdf#p=1" });
    expect(profile.result).toMatchObject({
      ambiguousNumberColumns: ["2024", "2025"],
      sample: expect.arrayContaining([
        expect.objectContaining({ Posten: "Lizenzen", "2025": "13.800" })
      ])
    });
  }, 120_000);

  it("opens the workbook read-only for openpyxl formula inspection", async () => {
    usePython();
    const result = await run({
      file: "Lizenzen.xlsx",
      code: [
        "import openpyxl",
        "wb = openpyxl.load_workbook(workbook_bytes(), data_only=False)",
        'result = wb["Kosten"]["C7"].value'
      ].join("\n")
    });
    expect(result).toMatchObject({ success: true, result: "=C4+C5" });
  }, 120_000);
});
