import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { editDocument, type EditDocumentOutcome } from "./edit-document.js";
import { loadWorkbook } from "./xlsx-library-ops.js";

let dir: string;
beforeAll(async () => {
  dir = await makeTempDir("mokun-edit-xlsx-structure-");
});

type Book = Awaited<ReturnType<typeof loadWorkbook>>;

async function emptyBook(): Promise<Book> {
  const mod = (await import("@excel.js/exceljs")) as typeof import("@excel.js/exceljs") & {
    default?: typeof import("@excel.js/exceljs");
  };
  const { Workbook } = mod.default ?? mod;
  return loadWorkbook(Buffer.from(await new Workbook().xlsx.writeBuffer()));
}

/** Umsatz: Jan–Jun in B:G with a total column H; Plan: pulls Umsatz!H2 and Umsatz!B3. */
async function workbookFile(name: string, extra?: (book: Book) => void): Promise<string> {
  const book = await emptyBook();
  const sales = book.addWorksheet("Umsatz");
  sales.addRow(["Produkt", "Jan", "Feb", "Mar", "Apr", "Mai", "Jun", "Summe"]);
  sales.addRow(["Alpha", 10, 20, 30, 40, 50, 60, { formula: "SUM(B2:G2)" }]);
  sales.addRow(["Beta", 1, 2, 3, 4, 5, 6, { formula: "SUM(B3:G3)" }]);
  const plan = book.addWorksheet("Plan");
  plan.addRow(["Ziel", { formula: "Umsatz!H2" }, { formula: "Umsatz!B3+Plan!A5" }]);
  extra?.(book);
  const file = path.join(dir, name);
  await writeFile(file, Buffer.from(await book.xlsx.writeBuffer()));
  return file;
}

async function edit(file: string, ops: unknown): Promise<EditDocumentOutcome> {
  const result = await editDocument(file, ops, { beforeWrite: () => undefined });
  if ("error" in result) throw new Error(result.error);
  expect(result.failed).toEqual([]);
  return result;
}

async function sheet(file: string, name: string) {
  return (await loadWorkbook(await readFile(file))).getWorksheet(name)!;
}

function formulaOf(ws: Awaited<ReturnType<typeof sheet>>, ref: string): unknown {
  return ws.getCell(ref).formula;
}

describe("edit_document — formulas follow structural Excel edits", () => {
  it("expands a range that straddles an inserted column and moves the total", async () => {
    const file = await workbookFile("cols-inside.xlsx");
    await edit(file, [{ op: "insert_cols", sheet: "Umsatz", at: "C" }]);
    const ws = await sheet(file, "Umsatz");
    expect(ws.getCell("I1").value).toBe("Summe");
    expect(formulaOf(ws, "I2")).toBe("SUM(B2:H2)");
    expect(formulaOf(ws, "I3")).toBe("SUM(B3:H3)");
  });

  it("does not expand a range for a column inserted directly after it", async () => {
    const file = await workbookFile("cols-edge.xlsx");
    await edit(file, [{ op: "insert_cols", sheet: "Umsatz", at: "H" }]);
    const ws = await sheet(file, "Umsatz");
    expect(ws.getCell("I1").value).toBe("Summe");
    expect(formulaOf(ws, "I2")).toBe("SUM(B2:G2)");
  });

  it("re-points references from another sheet and leaves its own alone", async () => {
    const file = await workbookFile("cols-cross.xlsx");
    await edit(file, [{ op: "insert_cols", sheet: "Umsatz", at: "C" }]);
    const plan = await sheet(file, "Plan");
    expect(formulaOf(plan, "B1")).toBe("Umsatz!I2");
    expect(formulaOf(plan, "C1")).toBe("Umsatz!B3+Plan!A5");
  });

  it("turns a reference to a deleted row into #REF! and moves the rows behind it", async () => {
    const file = await workbookFile("rows-delete.xlsx");
    const result = await edit(file, [{ op: "delete_rows", sheet: "Umsatz", at: 2 }]);
    const plan = await sheet(file, "Plan");
    expect(formulaOf(plan, "B1")).toBe("Umsatz!#REF!");
    expect(formulaOf(plan, "C1")).toBe("Umsatz!B2+Plan!A5");
    const ws = await sheet(file, "Umsatz");
    expect(ws.getCell("A2").value).toBe("Beta");
    expect(formulaOf(ws, "H2")).toBe("SUM(B2:G2)");
    expect(JSON.stringify(result.changes)).toContain("formula(s) re-pointed");
  });

  it("gives #REF! to a formula that pointed into the deleted row", async () => {
    const file = await workbookFile("rows-delete-ref.xlsx");
    await edit(file, [{ op: "delete_rows", sheet: "Umsatz", at: 3 }]);
    const plan = await sheet(file, "Plan");
    expect(formulaOf(plan, "C1")).toBe("Umsatz!#REF!+Plan!A5");
  });

  it("shrinks a range over a deleted column", async () => {
    const file = await workbookFile("cols-delete.xlsx");
    await edit(file, [{ op: "delete_cols", sheet: "Umsatz", at: "C" }]);
    const ws = await sheet(file, "Umsatz");
    expect(formulaOf(ws, "G2")).toBe("SUM(B2:F2)");
    expect(formulaOf(await sheet(file, "Plan"), "B1")).toBe("Umsatz!G2");
  });

  it("writes shared formulas out so every cell follows its own references", async () => {
    const file = await workbookFile("shared.xlsx", (book) => {
      const ws = book.getWorksheet("Umsatz")!;
      ws.getCell("H2").value = {
        formula: "SUM(B2:G2)",
        shareType: "shared",
        ref: "H2:H3"
      } as never;
      ws.getCell("H3").value = { sharedFormula: "H2", result: 21 } as never;
    });
    await edit(file, [{ op: "insert_cols", sheet: "Umsatz", at: "C" }]);
    const ws = await sheet(file, "Umsatz");
    expect(formulaOf(ws, "I2")).toBe("SUM(B2:H2)");
    expect(formulaOf(ws, "I3")).toBe("SUM(B3:H3)");
  });

  it("applies the ops in order, each on the references the previous one left", async () => {
    const file = await workbookFile("sequence.xlsx");
    await edit(file, [
      { op: "insert_cols", sheet: "Umsatz", at: "C" },
      { op: "insert_cols", sheet: "Umsatz", at: "I" }
    ]);
    const ws = await sheet(file, "Umsatz");
    expect(ws.getCell("J1").value).toBe("Summe");
    expect(formulaOf(ws, "J2")).toBe("SUM(B2:H2)");
  });
});

describe("edit_document — what ExcelJS leaves behind follows too", () => {
  it("moves merged ranges, the autofilter, conditional formats and validations", async () => {
    const file = await workbookFile("furniture.xlsx", (book) => {
      const ws = book.getWorksheet("Umsatz")!;
      ws.mergeCells("A6:B7");
      ws.autoFilter = "A1:H3";
      ws.addConditionalFormatting({
        ref: "B2:G3",
        rules: [{ type: "cellIs", operator: "greaterThan", formulae: [5], priority: 1 }]
      });
      ws.getCell("B9").dataValidation = { type: "list", allowBlank: true, formulae: ['"x,y"'] };
    });
    const result = await edit(file, [{ op: "insert_rows", sheet: "Umsatz", at: 2, count: 2 }]);
    const ws = await sheet(result.outputAbs, "Umsatz");
    expect(ws.model.merges).toEqual(["A8:B9"]);
    expect(ws.autoFilter).toBe("A1:H5");
    expect(ws.conditionalFormattings.map((c) => c.ref)).toEqual(["B4:G5"]);
    expect(Object.keys(ws.dataValidations.model)).toEqual(["B11"]);
  });

  it("drops a merge and a validation that sat in a deleted row", async () => {
    const file = await workbookFile("furniture-delete.xlsx", (book) => {
      const ws = book.getWorksheet("Umsatz")!;
      ws.mergeCells("A6:B7");
      ws.getCell("B9").dataValidation = { type: "list", formulae: ['"x,y"'] };
    });
    const result = await edit(file, [{ op: "delete_rows", sheet: "Umsatz", at: 6, count: 4 }]);
    const ws = await sheet(result.outputAbs, "Umsatz");
    expect(ws.model.merges ?? []).toEqual([]);
    expect(Object.keys(ws.dataValidations.model)).toEqual([]);
  });

  it("moves defined names that point into the edited sheet", async () => {
    const file = await workbookFile("names.xlsx", (book) => {
      book.definedNames.add("Umsatz!$B$2:$G$2", "Alpha");
    });
    await edit(file, [{ op: "insert_cols", sheet: "Umsatz", at: "C" }]);
    const book = await loadWorkbook(await readFile(file));
    expect(book.definedNames.model).toEqual([{ name: "Alpha", ranges: ["Umsatz!$B$2:$H$2"] }]);
  });

  it("says in the op summary which parts it did not adjust", async () => {
    const file = await workbookFile("tables.xlsx", (book) => {
      book.getWorksheet("Plan")!.addTable({
        name: "Tabelle1",
        ref: "E1",
        columns: [{ name: "a" }, { name: "b" }],
        rows: [[1, 2]]
      });
    });
    const result = await edit(file, [{ op: "insert_cols", sheet: "Plan", at: "A" }]);
    expect(JSON.stringify(result.changes)).toContain("not adjusted: Excel table ranges");
  });
});
