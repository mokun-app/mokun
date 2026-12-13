/**
 * create_spreadsheet mode "edit_cells" — a tolerated spelling routed through
 * edit_document's surgical cell plane (the ExcelJS round-trip editor is gone).
 * Cases carried over from the former office-edit-cells.test.ts.
 */
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { editCellsAsDocumentOps } from "../../office-edit/edit-cells-alias.js";
import { cellValue } from "../../office-edit/edit-xlsx-op.js";
import { handleSpreadsheetTool } from "./spreadsheet-tool-handlers.js";

interface EditResult {
  success: boolean;
  status?: string;
  mode?: string;
  edits?: string[];
  failed?: Array<{ index: number; reason: string }>;
  error?: string;
  writtenPaths?: string[];
}

async function fixture(): Promise<{ root: string; rel: string }> {
  const root = await makeTempDir("mokun-xlsx-edit-");
  const created = JSON.parse(
    (await handleSpreadsheetTool(
      "create_spreadsheet",
      root,
      {
        title: "Bericht",
        path: "uploads/bericht.xlsx",
        sheets: [
          {
            name: "Daten",
            columns: ["Artikel", "Menge"],
            rows: [
              ["Stuhl", 4],
              ["Tisch", 2]
            ]
          }
        ]
      },
      {}
    ))!
  ) as { success: boolean; path: string };
  expect(created.success).toBe(true);
  return { root, rel: created.path };
}

async function editCells(
  root: string,
  args: Record<string, unknown>,
  deps = {}
): Promise<EditResult> {
  return JSON.parse(
    (await handleSpreadsheetTool(
      "create_spreadsheet",
      root,
      { mode: "edit_cells", ...args },
      deps
    ))!
  ) as EditResult;
}

async function readCell(root: string, rel: string, ref: string): Promise<unknown> {
  const ExcelJS =
    (await import("@excel.js/exceljs")).default ?? (await import("@excel.js/exceljs"));
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(path.join(root, rel));
  return workbook.worksheets[0]!.getCell(ref).value;
}

describe("create_spreadsheet mode edit_cells → edit_document", () => {
  it("edits in place with values and formulas, reporting before → after", async () => {
    const { root, rel } = await fixture();
    const result = await editCells(root, {
      path: rel,
      cells: [
        { ref: "B2", value: 10 },
        { ref: "C2", formula: "=B2*9" }
      ]
    });
    expect(result).toMatchObject({ success: true, status: "ok", mode: "edit_cells" });
    expect(result.edits?.join(" ")).toContain('B2 (Stuhl): "4" → 10');
    expect(await readCell(root, rel, "B2")).toBe(10);
    expect(await readCell(root, rel, "C2")).toMatchObject({ formula: "B2*9" });
  });

  it("reports bad cells individually and applies the good ones", async () => {
    const { root, rel } = await fixture();
    const result = await editCells(root, {
      path: rel,
      cells: [{ ref: "B2", value: 7 }, { ref: "nope", value: 1 }, { ref: "Z99" }]
    });
    expect(result.status).toBe("partial");
    expect(result.failed?.map((f) => f.index)).toEqual([1, 2]);
    expect(result.failed?.[0]?.reason).toContain('"nope" is not a cell address');
    expect(result.failed?.[1]?.reason).toContain("set needs value or formula for Z99");
    expect(await readCell(root, rel, "B2")).toBe(7);
  });

  it("names an unknown sheet with the available ones", async () => {
    const { root, rel } = await fixture();
    const result = await editCells(root, {
      path: rel,
      sheet: "Falsch",
      cells: [{ ref: "A1", value: 1 }]
    });
    expect(result.success).toBe(false);
    expect(result.failed?.[0]?.reason).toContain('sheet "Falsch" not found (sheets: Daten)');
  });

  it("refuses paths outside the workspace, missing cells and a missing path; checkpoints the workbook", async () => {
    const { root, rel } = await fixture();
    expect(
      (await editCells(root, { path: "../outside.xlsx", cells: [{ ref: "A1", value: 1 }] })).error
    ).toContain("must be in the chat workspace or the working folder");
    expect((await editCells(root, { path: rel })).error).toContain("cells");
    expect((await editCells(root, { cells: [{ ref: "A1", value: 1 }] })).error).toContain("path");
    const checkpoints: string[] = [];
    const result = await editCells(
      root,
      { path: rel, cells: [{ ref: "A2", value: "Sessel" }] },
      {
        checkpointManager: { recordBeforeWrite: (p: string) => checkpoints.push(p) }
      }
    );
    expect(result.success).toBe(true);
    expect(checkpoints).toEqual([rel]);
    expect(await readCell(root, rel, "A2")).toBe("Sessel");
  });

  it("unwraps value wrappers instead of writing them as text", async () => {
    const { root, rel } = await fixture();
    const result = await editCells(root, {
      path: rel,
      cells: [
        { ref: "A4", value: { text: "Bank" } },
        { ref: "B3", value: { type: "number", value: 7 } },
        { ref: "B4", value: "12" },
        { ref: "C2", value: { $t: "5" } },
        { ref: "D2", value: { color: "red" } }
      ]
    });
    expect(await readCell(root, rel, "A4")).toBe("Bank");
    expect(await readCell(root, rel, "B3")).toBe(7);
    expect(await readCell(root, rel, "B4")).toBe(12);
    expect(await readCell(root, rel, "C2")).toBe(5);
    expect(result.failed?.[0]?.reason).toContain('send e.g. {ref: "B3", value: 1600}');
  });

  it("translates aliases: JSON strings, cell/cell_ref/address, 1-based row/col, numFmt", () => {
    expect(
      editCellsAsDocumentOps(
        [
          '{"ref": "B7", "value": 3}',
          { cell: "A1", value: "x" },
          { address: "$C$3", value: true },
          { row: 2, col: 1, value: 5 }
        ],
        "Daten"
      )
    ).toEqual([
      { op: "set", ref: "B7", value: 3, sheet: "Daten" },
      { op: "set", ref: "A1", value: "x", sheet: "Daten" },
      { op: "set", ref: "$C$3", value: true, sheet: "Daten" },
      { op: "set", ref: "A2", value: 5, sheet: "Daten" }
    ]);
    expect(cellValue("12,5")).toEqual({ value: "12,5" });
    expect("reason" in cellValue([1, 2])).toBe(true);
  });

  it("converts number text only when it prints back as the same text", () => {
    for (const text of ["1,500", "3.10", "007", "12345678901234567890", "1e3"])
      expect(cellValue(text)).toEqual({ value: text });
    expect(cellValue("2100")).toEqual({ value: 2100 });
    expect(cellValue("-3.5")).toEqual({ value: -3.5 });
    expect(cellValue(1600)).toEqual({ value: 1600 });
    expect(cellValue({ $t: "5" })).toEqual({ value: 5 });
    expect(cellValue({ $t: "3.10" })).toEqual({ value: "3.10" });
    expect(cellValue({ text: "Apr" })).toEqual({ value: "Apr" });
  });
});
