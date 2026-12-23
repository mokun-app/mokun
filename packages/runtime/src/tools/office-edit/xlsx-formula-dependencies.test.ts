import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { editDocument } from "./edit-document.js";

type Workbook = InstanceType<typeof import("@excel.js/exceljs").Workbook>;

async function workbookFile(fill: (book: Workbook) => void): Promise<string> {
  const mod = (await import("@excel.js/exceljs")) as typeof import("@excel.js/exceljs") & {
    default?: typeof import("@excel.js/exceljs");
  };
  const book = new (mod.default ?? mod).Workbook();
  fill(book);
  const file = path.join(await makeTempDir("mokun-xlsx-deps-"), "book.xlsx");
  await writeFile(file, Buffer.from(await book.xlsx.writeBuffer()));
  return file;
}

/** Stored results here are deliberately ones the evaluator cannot or need not produce. */
function mixed(book: Workbook): void {
  const data = book.addWorksheet("Data");
  data.addRow(["a", "b", "c", "d"]);
  data.getCell("A2").value = 2;
  data.getCell("A3").value = 3;
  data.getCell("A4").value = 4;
  data.getCell("B2").value = { formula: "A2*10", result: 20, shareType: "shared", ref: "B2:B4" };
  data.getCell("B3").value = { sharedFormula: "B2", result: 30 };
  data.getCell("B4").value = { sharedFormula: "B2", result: 40 };
  data.getCell("C2").value = { formula: 'IF(A2>1,"high","low")', result: "high" };
  data.getCell("C3").value = { formula: "A3+Z99", result: 3 };
  data.getCell("C4").value = { formula: "ROUND(-2.5,0)", result: -3 };
  data.getCell("D2").value = { formula: "B3*2", result: 60 };
  data.getCell("D3").value = { formula: "SUM(amounts)", result: 9 };
  data.getCell("D4").value = { formula: "TODAY()", result: 45000 };
  book.definedNames.add("Data!$A$2:$A$4", "amounts");
  const sum = book.addWorksheet("Sum");
  sum.getCell("A1").value = { formula: "SUM(Data!B2:B4)", result: 90 };
  sum.getCell("A2").value = { formula: "Data!D2+1", result: 61 };
  sum.getCell("A3").value = { formula: "'Data'!A4*2", result: 8 };
  sum.getCell("B1").value = "note";
}

/** Every formula cell of the file as `sheet!ref` → stored result (undefined = none). */
async function stored(file: string): Promise<Record<string, string | undefined>> {
  const parts = unzipSync(await readFile(file));
  const out: Record<string, string | undefined> = {};
  for (const [n, sheet] of [
    [1, "Data"],
    [2, "Sum"]
  ] as const) {
    const xml = strFromU8(parts[`xl/worksheets/sheet${n}.xml`]!);
    for (const [cell, ref] of xml.matchAll(/<c r="([A-Z]+\d+)"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g))
      if (cell.includes("<f")) out[`${sheet}!${ref}`] = /<v>([^<]*)<\/v>/.exec(cell)?.[1];
  }
  return out;
}

async function edit(file: string, ops: unknown): Promise<void> {
  const result = await editDocument(file, ops, { beforeWrite: () => undefined });
  if ("error" in result) throw new Error(result.error);
  expect(result.failed).toEqual([]);
  expect(result.outputAbs).toBe(file);
}

describe("edit_document — only results that depend on the edit are refreshed", () => {
  it("keeps every stored result when an unrelated cell changes", async () => {
    const file = await workbookFile(mixed);
    const before = await stored(file);
    await edit(file, [{ op: "set", ref: "Sum!B1", value: "changed" }]);
    // TODAY() changes on its own, so its old result is never kept.
    expect(await stored(file)).toEqual({ ...before, "Data!D4": undefined });
  });

  it("refreshes direct, transitive, cross-sheet, shared and named dependents only", async () => {
    const file = await workbookFile(mixed);
    const before = await stored(file);
    await edit(file, [{ op: "set", ref: "Data!A3", value: 5 }]);
    expect(await stored(file)).toEqual({
      ...before,
      "Data!B3": "50", // shared follower
      "Data!C3": undefined, // reads the blank Z99, which the evaluator cannot compute
      "Data!D2": "100", // transitive through B3
      "Data!D3": undefined, // through the defined name, which the evaluator does not resolve
      "Data!D4": undefined,
      "Sum!A1": undefined, // cross-sheet range
      "Sum!A2": undefined // transitive across sheets
    });
  });

  it("leaves results alone that an inserted row does not reach", async () => {
    const file = await workbookFile((book) => {
      const data = book.addWorksheet("Data");
      data.addRow([1, { formula: 'IF(A1>0,"y","n")', result: "y" }]);
      data.addRow([2]);
      data.addRow([3, { formula: "SUM(A2:A3)", result: 5 }]);
      const other = book.addWorksheet("Sum");
      other.getCell("A1").value = 7;
      other.getCell("B1").value = { formula: 'IF(A1>0,"y","n")', result: "y" };
    });
    await edit(file, [{ op: "insert_rows", sheet: "Data", at: 3, count: 1 }]);
    expect(await stored(file)).toEqual({
      "Data!B1": "y",
      "Data!B4": "5",
      "Sum!B1": "y"
    });
  });
});
