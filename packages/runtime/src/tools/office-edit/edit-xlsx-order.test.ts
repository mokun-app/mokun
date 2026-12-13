import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { editDocument, type EditDocumentOutcome } from "./edit-document.js";
import { loadWorkbook } from "./xlsx-library-ops.js";

const EURO = '#,##0 "€"';
const HEADER_FILL = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDDEBF7" } } as const;

let dir: string;
beforeAll(async () => {
  dir = await makeTempDir("mokun-edit-xlsx-order-");
});

async function emptyWorkbookBytes(): Promise<Buffer> {
  const mod = (await import("@excel.js/exceljs")) as typeof import("@excel.js/exceljs") & {
    default?: typeof import("@excel.js/exceljs");
  };
  const { Workbook } = mod.default ?? mod;
  return Buffer.from(await new Workbook().xlsx.writeBuffer());
}

/** Product sales Jan–Jun in A:G with a bold, filled header, € amounts, and a total column H. */
async function salesWorkbook(name: string): Promise<string> {
  const book = await loadWorkbook(await emptyWorkbookBytes());
  const ws = book.addWorksheet("Umsatz");
  ws.addRow(["Produkt", "Jan", "Feb", "Mar", "Apr", "Mai", "Jun", "Summe"]);
  ws.addRow(["Alpha", 10, 20, 30, 40, 50, 60, { formula: "SUM(B2:G2)" }]);
  ws.addRow(["Beta", 1, 2, 3, 4, 5, 6, { formula: "SUM(B3:G3)" }]);
  ws.getRow(1).height = 28;
  for (let c = 1; c <= 8; c++) {
    const head = ws.getCell(1, c);
    head.font = { bold: true };
    head.fill = HEADER_FILL;
    head.alignment = { horizontal: "center" };
    head.border = { bottom: { style: "thin" } };
    ws.getColumn(c).width = c === 1 ? 18 : 11 + c;
    if (c > 1) for (const r of [2, 3]) ws.getCell(r, c).numFmt = EURO;
  }
  const file = path.join(dir, name);
  await writeFile(file, Buffer.from(await book.xlsx.writeBuffer()));
  return file;
}

async function edit(file: string, ops: unknown): Promise<EditDocumentOutcome> {
  const result = await editDocument(file, ops, { beforeWrite: () => undefined });
  if ("error" in result) throw new Error(result.error);
  return result;
}

describe("edit_document — Excel ops run in the order sent", () => {
  it("applies a cell edit that follows a column insert on the shifted sheet", async () => {
    const file = await salesWorkbook("order-cols.xlsx");
    const result = await edit(file, [
      { op: "insert_cols", sheet: "Umsatz", at: 8 },
      {
        op: "set",
        sheet: "Umsatz",
        cells: [
          { ref: "H1", value: "Jul" },
          { ref: "H2", value: 70 },
          { ref: "H3", value: 7 },
          { ref: "I2", formula: "SUM(B2:H2)" },
          { ref: "I3", formula: "SUM(B3:H3)" }
        ]
      }
    ]);
    expect(result.failed).toEqual([]);
    expect(result.written).toBe(true);
    const ws = (await loadWorkbook(await readFile(file))).getWorksheet("Umsatz")!;
    expect(ws.getCell("H1").value).toBe("Jul");
    expect(ws.getCell("H2").value).toBe(70);
    expect(ws.getCell("I1").value).toBe("Summe");
    expect(ws.getCell("I2").value).toMatchObject({ formula: "SUM(B2:H2)" });
    expect(ws.getCell("I3").value).toMatchObject({ formula: "SUM(B3:H3)" });
    expect(ws.getCell("G2").value).toBe(60);
  });

  it("applies cell edits before and after a row insert on the sheet each saw", async () => {
    const file = await salesWorkbook("order-rows.xlsx");
    const result = await edit(file, [
      { op: "set", sheet: "Umsatz", ref: "A3", value: "Beta (alt)" },
      { op: "insert_rows", sheet: "Umsatz", at: 2, rows: [["Neu", 5]] },
      { op: "set", sheet: "Umsatz", ref: "A4", value: "Beta (neu)" },
      { op: "append_rows", sheet: "Umsatz", rows: [["Ende", 1]] }
    ]);
    expect(result.failed).toEqual([]);
    expect(result.changes).toHaveLength(4);
    const ws = (await loadWorkbook(await readFile(file))).getWorksheet("Umsatz")!;
    expect(["A2", "A3", "A4", "A5"].map((ref) => ws.getCell(ref).value)).toEqual([
      "Neu",
      "Alpha",
      "Beta (neu)",
      "Ende"
    ]);
  });

  it("reports a failed structural op at its own index and keeps applying the rest", async () => {
    const file = await salesWorkbook("order-failed.xlsx");
    const result = await edit(file, [
      { op: "rename_sheet", sheet: "Gibt es nicht", name: "X" },
      { op: "set", sheet: "Umsatz", ref: "A2", value: "Gamma" }
    ]);
    expect(result.failed.map((f) => f.index)).toEqual([0]);
    expect(result.changes).toHaveLength(1);
  });
});

describe("edit_document — inserted Excel columns and rows inherit the neighbour's format", () => {
  it("gives an inserted column the left neighbour's cell styles and width", async () => {
    const file = await salesWorkbook("inherit-cols.xlsx");
    await edit(file, [{ op: "insert_cols", sheet: "Umsatz", at: 8 }]);
    const ws = (await loadWorkbook(await readFile(file))).getWorksheet("Umsatz")!;
    expect(ws.getCell("H1").font?.bold).toBe(true);
    expect(ws.getCell("H1").fill).toMatchObject(HEADER_FILL);
    expect(ws.getCell("H1").alignment?.horizontal).toBe("center");
    expect(ws.getCell("H1").border).toMatchObject({ bottom: { style: "thin" } });
    expect(ws.getCell("H2").numFmt).toBe(EURO);
    expect(ws.getColumn(8).width).toBe(ws.getColumn(7).width);
    expect(ws.getColumn(8).width).toBe(18);
    expect(ws.getCell("I1").value).toBe("Summe");
  });

  it("takes the right neighbour's format for a column inserted at column 1", async () => {
    const file = await salesWorkbook("inherit-col-1.xlsx");
    await edit(file, [{ op: "insert_cols", sheet: "Umsatz", at: 1 }]);
    const ws = (await loadWorkbook(await readFile(file))).getWorksheet("Umsatz")!;
    expect(ws.getCell("A1").font?.bold).toBe(true);
    expect(ws.getColumn(1).width).toBe(18);
  });

  it("gives an inserted row the row above's cell styles and height", async () => {
    const file = await salesWorkbook("inherit-rows.xlsx");
    await edit(file, [{ op: "insert_rows", sheet: "Umsatz", at: 3, rows: [["Neu", 5]] }]);
    const ws = (await loadWorkbook(await readFile(file))).getWorksheet("Umsatz")!;
    expect(ws.getCell("A3").value).toBe("Neu");
    expect(ws.getCell("C3").numFmt).toBe(EURO);
    const above = await salesWorkbook("inherit-rows-top.xlsx");
    await edit(above, [{ op: "insert_rows", sheet: "Umsatz", at: 1, count: 1 }]);
    const top = (await loadWorkbook(await readFile(above))).getWorksheet("Umsatz")!;
    expect(top.getCell("B1").font?.bold).toBe(true);
    expect(top.getRow(1).height).toBe(28);
  });
});

describe("edit_document — appended Excel rows inherit the last body row's format", () => {
  it("copies the body row's cell styles, never the header's", async () => {
    const file = await salesWorkbook("append-body.xlsx");
    await edit(file, [{ op: "append_rows", sheet: "Umsatz", rows: [["Gamma", 7, 8]] }]);
    const ws = (await loadWorkbook(await readFile(file))).getWorksheet("Umsatz")!;
    expect(ws.getCell("A4").value).toBe("Gamma");
    expect(ws.getCell("B4").numFmt).toBe(EURO);
    expect(ws.getCell("C4").numFmt).toBe(EURO);
    expect(ws.getCell("A4").font?.bold).not.toBe(true);
    expect(ws.getCell("B4").fill).not.toMatchObject(HEADER_FILL);
  });

  it("carries the body row's custom height", async () => {
    const book = await loadWorkbook(await emptyWorkbookBytes());
    const ws = book.addWorksheet("Liste");
    ws.addRow(["Name", "Preis"]);
    ws.addRow(["Alpha", 5]);
    ws.getRow(2).height = 21;
    ws.getCell("B2").numFmt = EURO;
    const file = path.join(dir, "append-height.xlsx");
    await writeFile(file, Buffer.from(await book.xlsx.writeBuffer()));
    await edit(file, [{ op: "append_rows", sheet: "Liste", rows: [["Beta", 6]] }]);
    const out = (await loadWorkbook(await readFile(file))).getWorksheet("Liste")!;
    expect(out.getRow(3).height).toBe(21);
    expect(out.getCell("B3").numFmt).toBe(EURO);
  });

  it("takes no styling from a sheet that holds only the header", async () => {
    const book = await loadWorkbook(await emptyWorkbookBytes());
    const ws = book.addWorksheet("Kopf");
    ws.addRow(["Name", "Preis"]);
    ws.getRow(1).height = 30;
    for (const c of [1, 2]) {
      ws.getCell(1, c).font = { bold: true };
      ws.getCell(1, c).fill = HEADER_FILL;
    }
    const file = path.join(dir, "append-header-only.xlsx");
    await writeFile(file, Buffer.from(await book.xlsx.writeBuffer()));
    await edit(file, [{ op: "append_rows", sheet: "Kopf", rows: [["Alpha", 5]] }]);
    const out = (await loadWorkbook(await readFile(file))).getWorksheet("Kopf")!;
    expect(out.getCell("A2").value).toBe("Alpha");
    expect(out.getCell("A2").font?.bold).not.toBe(true);
    expect(out.getCell("B2").fill).not.toMatchObject(HEADER_FILL);
    expect(out.getRow(2).height).not.toBe(30);
  });
});

describe("edit_document — Excel set refuses edits that compute wrong", () => {
  it("refuses locale number text in a column of numbers and keeps the cell", async () => {
    const file = await salesWorkbook("number-text.xlsx");
    const result = await edit(file, [
      { op: "set", ref: "Umsatz!G2", value: "1.510,00 €" },
      { op: "set", ref: "Umsatz!G3", value: "2 675,50" },
      { op: "set", ref: "Umsatz!A2", value: "1.510,00 €" },
      { op: "set", ref: "Umsatz!F2", value: "31.12.2028" }
    ]);
    expect(result.failed.map((f) => f.index)).toEqual([0, 1]);
    expect(result.failed[0]!.reason).toContain("JSON number");
    const ws = (await loadWorkbook(await readFile(file))).getWorksheet("Umsatz")!;
    expect(ws.getCell("G2").value).toBe(60);
    expect(ws.getCell("G3").value).toBe(6);
    expect(ws.getCell("A2").value).toBe("1.510,00 €");
  });

  it("refuses a formula that includes its own cell", async () => {
    const file = await salesWorkbook("circular.xlsx");
    const result = await edit(file, [
      { op: "set", ref: "Umsatz!H2", formula: "=SUM(B2:H2)" },
      { op: "set", ref: "Umsatz!H3", formula: "=SUM(B3:G3)" }
    ]);
    expect(result.failed.map((f) => f.index)).toEqual([0]);
    expect(result.failed[0]!.reason).toContain("circular");
    expect(result.changes.join(" ")).toContain("(= 21)");
  });
});
