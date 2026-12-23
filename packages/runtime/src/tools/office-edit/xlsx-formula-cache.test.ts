import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { extractDocumentArtifact } from "../document/extract-artifact.js";
import { editDocument } from "./edit-document.js";

type Workbook = InstanceType<typeof import("@excel.js/exceljs").Workbook>;

async function workbookFile(name: string, fill: (book: Workbook) => void): Promise<string> {
  const mod = (await import("@excel.js/exceljs")) as typeof import("@excel.js/exceljs") & {
    default?: typeof import("@excel.js/exceljs");
  };
  const book = new (mod.default ?? mod).Workbook();
  fill(book);
  const file = path.join(await makeTempDir("mokun-xlsx-cache-"), name);
  await writeFile(file, Buffer.from(await book.xlsx.writeBuffer()));
  return file;
}

/** `SUM(B1:B2)` in B3 (cached 3), a running total on it, and a total on a second sheet. */
function totals(book: Workbook): void {
  const data = book.addWorksheet("Data");
  data.addRow(["a", 1]);
  data.addRow(["b", 2]);
  data.addRow(["sum", { formula: "SUM(B1:B2)", result: 3 }]);
  data.addRow(["double", { formula: "B3*2", result: 6 }]);
  book.addWorksheet("Report").addRow(["total", { formula: "Data!B3", result: 3 }]);
}

async function edit(file: string, ops: unknown) {
  const result = await editDocument(file, ops, { beforeWrite: () => undefined });
  if ("error" in result) throw new Error(result.error);
  expect(result.failed).toEqual([]);
  return result;
}

/** Cached value of one cell as stored in the package, or undefined. */
async function cached(file: string, sheet: number, ref: string): Promise<string | undefined> {
  const parts = unzipSync(await readFile(file));
  const xml = strFromU8(parts[`xl/worksheets/sheet${sheet}.xml`]!);
  const cell = new RegExp(`<c r="${ref}"[^>]*?(?:/>|>[\\s\\S]*?</c>)`).exec(xml)?.[0] ?? "";
  return /<v>([^<]*)<\/v>/.exec(cell)?.[1];
}

async function recalculatesOnOpen(file: string): Promise<boolean> {
  const parts = unzipSync(await readFile(file));
  return strFromU8(parts["xl/workbook.xml"]!).includes('fullCalcOnLoad="1"');
}

describe("edit_document — recalculated results", () => {
  it("reads blank cells as 0 and follows defined names", async () => {
    const file = await workbookFile("names.xlsx", (book) => {
      const data = book.addWorksheet("Data");
      data.addRow(["net", 10]);
      data.addRow(["gross", { formula: "B1*(1+Rate)", result: 12 }]);
      data.addRow(["all", { formula: "SUM(Amounts)", result: 10 }]);
      data.addRow(["empty", { formula: "B1+D9", result: 10 }]);
      data.getCell("E1").value = 0.2;
      book.definedNames.add("Data!$E$1", "Rate");
      book.definedNames.add("Data!$B$1:$B$1", "Amounts");
    });
    await edit(file, [{ op: "set", ref: "Data!B1", value: 100 }]);
    expect(await cached(file, 1, "B2")).toBe("120");
    expect(await cached(file, 1, "B3")).toBe("100");
    expect(await cached(file, 1, "B4")).toBe("100");
  });
});

describe("edit_document — cached formula results after an edit", () => {
  it("never keeps the old result of a formula after a value changes", async () => {
    const file = await workbookFile("set.xlsx", totals);
    await edit(file, [{ op: "set", ref: "Data!B1", value: 100 }]);
    expect(await recalculatesOnOpen(file)).toBe(true);
    expect(await cached(file, 1, "B3")).toBe("102");
    expect(await cached(file, 1, "B4")).toBe("204");
    // A cross-sheet formula cannot be computed here: no number rather than the old one.
    expect(await cached(file, 2, "B1")).toBeUndefined();
    const artifact = await extractDocumentArtifact(file);
    expect(artifact.text).toContain("=Data!B3");
  });

  it("recomputes or drops results after appended rows", async () => {
    const file = await workbookFile("append.xlsx", (book) => {
      const data = book.addWorksheet("Data");
      data.addRow(["sum", { formula: "SUM(B3:B9)", result: 0 }]);
      data.addRow(["kind", "amount"]);
    });
    await edit(file, [{ op: "append_rows", sheet: "Data", rows: [["x", 7]] }]);
    expect(await recalculatesOnOpen(file)).toBe(true);
    expect(await cached(file, 1, "B1")).toBe("7");
  });

  it("updates results after rows are deleted through the library", async () => {
    const file = await workbookFile("delete.xlsx", totals);
    await edit(file, [{ op: "delete_rows", sheet: "Data", at: 1, count: 1 }]);
    expect(await recalculatesOnOpen(file)).toBe(true);
    expect(await cached(file, 1, "B2")).toBe("2");
    expect(await cached(file, 1, "B3")).toBe("4");
    expect(await cached(file, 2, "B1")).toBeUndefined();
  });

  it("keeps the recalculation flag through a later style-only library edit", async () => {
    const file = await workbookFile("style.xlsx", totals);
    await edit(file, [{ op: "set", ref: "Data!B1", value: 5 }]);
    await edit(file, [{ op: "number_format", sheet: "Data", range: "B1:B3", numFmt: "0.00" }]);
    expect(await recalculatesOnOpen(file)).toBe(true);
    expect(await cached(file, 1, "B3")).toBe("7");
  });

  it("does not tell the model a shared formula follower is its anchor's formula", async () => {
    const file = await workbookFile("shared.xlsx", (book) => {
      const data = book.addWorksheet("Data");
      const master = 'IF(A1>0,"up","down")';
      data.addRow([1, { formula: master, result: "up", shareType: "shared", ref: "B1:B2" }]);
      data.addRow([2, { sharedFormula: "B1", result: "up" }]);
    });
    await edit(file, [{ op: "set", ref: "A2", value: -9 }]);
    const artifact = await extractDocumentArtifact(file);
    expect(artifact.text).toContain('=IF(A2>0,"up","down")');
  });
});
