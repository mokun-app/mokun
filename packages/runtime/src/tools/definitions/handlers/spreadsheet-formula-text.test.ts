import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { openZip } from "../../document/zip-read.js";
import { handleSpreadsheetTool } from "./spreadsheet-tool-handlers.js";

interface CreateResult {
  success: boolean;
  path: string;
  textLooksLikeFormula?: string[];
  message: string;
}

async function create(sheets: unknown): Promise<{ result: CreateResult; sheetXml: string }> {
  const root = await makeTempDir("mokun-xlsx-formula-text-");
  const result = JSON.parse(
    (await handleSpreadsheetTool("create_spreadsheet", root, { path: "m.xlsx", sheets }, {}))!
  ) as CreateResult;
  const zip = await openZip(path.join(root, result.path), (n) => n.startsWith("xl/"));
  const xml = new TextDecoder().decode((await zip.bytes("xl/worksheets/sheet1.xml"))!);
  const strings = zip.bytes("xl/sharedStrings.xml");
  return { result, sheetXml: xml + new TextDecoder().decode((await strings) ?? new Uint8Array()) };
}

describe("create_spreadsheet — formula-looking text", () => {
  it("reports text cells that start like a formula and keeps them text", async () => {
    const { result, sheetXml } = await create([
      {
        name: "Umsätze",
        columns: ["Monat", "Betrag"],
        rows: [
          ["Jan", 100],
          ["Summe", "=SUM(B2:B3)"],
          ["Delta", { value: "=(B3-B2)/B2" }]
        ]
      }
    ]);
    expect(result.success).toBe(true);
    expect(result.textLooksLikeFormula).toEqual(["Umsätze!B3", "Umsätze!B4"]);
    expect(result.message).toContain('2 cells hold text that starts with "="');
    expect(result.message).toContain('{formula: "SUM(B2:B3)"}');
    expect(sheetXml).toContain("=SUM(B2:B3)");
    expect(sheetXml).not.toContain("<f>SUM(B2:B3)</f>");
  });

  it("does not report {formula} cells or ordinary text", async () => {
    const { result } = await create([
      {
        columns: ["Text", "Betrag"],
        rows: [
          ["=> Weiter", { formula: "SUM(B3:B3)" }],
          ["== Teil 1 ==", { formula: "=B3*2", bold: true }],
          ["Jan", 5]
        ]
      }
    ]);
    expect(result.success).toBe(true);
    expect(result.textLooksLikeFormula).toBeUndefined();
    expect(result.message).not.toContain("starts with");
  });
});
