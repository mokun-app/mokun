import { copyFile } from "node:fs/promises";
import path from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { generateCoworkCorpus, type CoworkCorpus } from "../document/fixtures/cowork-corpus.js";
import { openZip } from "../document/zip-read.js";
import { formulaTextReport, looksLikeFormulaText } from "../office-table-normalize.js";
import { editDocument, type EditDocumentOutcome } from "./edit-document.js";

let corpus: CoworkCorpus;
let dir: string;
beforeAll(async () => {
  dir = await makeTempDir("mokun-formula-text-");
  corpus = await generateCoworkCorpus(await makeTempDir("mokun-formula-text-corpus-"));
}, 60_000);

async function run(name: string, ops: unknown): Promise<EditDocumentOutcome> {
  const file = path.join(dir, name);
  await copyFile(corpus.files.xlsx, file);
  const result = await editDocument(file, ops, { beforeWrite: () => undefined });
  if ("error" in result) throw new Error(result.error);
  return result;
}

describe("looksLikeFormulaText", () => {
  it.each([
    "=SUM(B2:B7)",
    "=SUMME(B2:B7)",
    "=STDEV.S(A1:A9)",
    "=(B3-B2)/B2",
    "=B2*3",
    "=$A$1+1",
    "=Tabelle1!B2"
  ])("matches %s", (text) => expect(looksLikeFormulaText(text)).toBe(true));

  it.each(["=", "== Kapitel ==", "=> Weiter", "= Summe", "=(siehe unten)", "SUM(A1)", " =SUM(A1)"])(
    "leaves %j alone",
    (text) => expect(looksLikeFormulaText(text)).toBe(false)
  );
});

describe("formulaTextReport", () => {
  it("lists at most ten cells but counts them all, and singular reads singular", () => {
    const cells = Array.from({ length: 12 }, (_, i) => ({ ref: `Blatt!A${i + 1}`, text: "=A1+1" }));
    const report = formulaTextReport(cells, "cell")!;
    expect(report.refs).toHaveLength(10);
    expect(report.sentence).toContain("12 cells hold text");
    expect(report.sentence).toContain("+2 more");
    expect(formulaTextReport(cells.slice(0, 1), "cell")!.sentence).toContain("1 cell holds text");
    expect(formulaTextReport([], "cell")).toBeNull();
  });
});

describe("edit_document — formula-looking text", () => {
  it("reports text cells from set and append_rows and still writes them as text", async () => {
    const result = await run("text.xlsx", [
      { op: "set", ref: "Kosten!C5", value: "=SUM(B2:B7)" },
      { op: "append_rows", sheet: "Plan 2026", rows: [["2027-01", "=(B3-B2)/B2"]] }
    ]);
    expect(result.failed).toEqual([]);
    expect(result.textLooksLikeFormula).toHaveLength(2);
    expect(result.textLooksLikeFormula![0]).toBe("Kosten!C5");
    expect(result.textLooksLikeFormula![1]).toMatch(/^Plan 2026!B\d+$/);
    expect(result.note).toContain('2 cells hold text that starts with "="');
    expect(result.note).toContain("they stay text");
    const sheet = new TextDecoder().decode(
      (await (
        await openZip(path.join(dir, "text.xlsx"), (n) => /worksheets\/sheet\d+\.xml$/.test(n))
      ).bytes("xl/worksheets/sheet1.xml"))!
    );
    expect(sheet).toContain("=SUM(B2:B7)");
    expect(sheet).not.toMatch(/<f>SUM\(B2:B7\)<\/f>/);
  });

  it("reports text inside add_sheet rows", async () => {
    const result = await run("sheet.xlsx", [
      { op: "add_sheet", name: "Auswertung", columns: ["Monat", "Delta"], rows: [["Mai", "=B2*3"]] }
    ]);
    expect(result.textLooksLikeFormula).toEqual(["Auswertung!B2"]);
  });

  it("does not report formula cells or ordinary text", async () => {
    const result = await run("clean.xlsx", [
      { op: "set", cells: [{ ref: "D9", formula: "=SUM(B4:B5)" }], sheet: "Kosten" },
      { op: "set", ref: "Kosten!C5", value: "=> Weiter" },
      { op: "append_rows", sheet: "Plan 2026", rows: [["== Teil 1 ==", "="]] }
    ]);
    expect(result.failed).toEqual([]);
    expect(result.textLooksLikeFormula).toBeUndefined();
    expect(result.note ?? "").not.toContain("starts with");
  });
});
