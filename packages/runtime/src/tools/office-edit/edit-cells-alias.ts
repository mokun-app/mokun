/**
 * `create_spreadsheet` mode "edit_cells" — kept as a tolerated spelling, not a
 * second editor. Its cells become `edit_document` `set` ops, so every cell
 * edit of an existing workbook goes through the one surgical plane (charts,
 * pictures and styles untouched; before → after per cell). The former ExcelJS
 * round-trip editor is gone.
 */

import { formatA1CellRef } from "../office-table-normalize.js";

type Raw = Record<string, unknown>;

function parse(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

/** edit_cells `cells` → edit_document ops (`{ref, value|formula, numFmt?}`; 1-based `{row, col}` → A1, as edit_cells took them). */
export function editCellsAsDocumentOps(cells: readonly unknown[], sheet?: string): Raw[] {
  return cells.map((raw) => {
    const cell = (parse(raw) && typeof parse(raw) === "object" ? parse(raw) : {}) as Raw;
    const named = cell.ref ?? cell.cell ?? cell.cell_ref ?? cell.address;
    const row = typeof cell.row === "number" ? cell.row : Number.NaN;
    const col = typeof cell.col === "number" ? cell.col : Number.NaN;
    const ref =
      typeof named === "string" && named.trim()
        ? named.trim()
        : Number.isInteger(row) && Number.isInteger(col) && row >= 1 && col >= 1
          ? formatA1CellRef(row - 1, col - 1)
          : "";
    const {
      ref: _ref,
      cell: _cell,
      cell_ref: _cellRef,
      address: _address,
      row: _row,
      col: _col,
      ...rest
    } = cell;
    return { ...rest, op: "set", ref, ...(sheet && rest.sheet === undefined ? { sheet } : {}) };
  });
}
