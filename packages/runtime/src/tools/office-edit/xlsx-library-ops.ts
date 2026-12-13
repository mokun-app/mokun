/**
 * Structural workbook ops through ExcelJS: insert/delete rows and columns, add/rename sheets, copy styles,
 * number formats. A library round-trip cannot keep every part, so a preflight
 * inventories what ExcelJS would drop (charts, pivots, pictures, VBA,
 * external links, data validation, tables). If any is present, the result is
 * written beside the original as `<name> (edited).xlsx` — never a silent loss.
 */

import path from "node:path";

import { isRecord } from "../../utils/unknown-record.js";
import { columnIndex } from "../document/ref.js";
import { formulaTextCells } from "../office-table-normalize.js";
import type { OoxmlPackage } from "./ooxml-package.js";
import type { OpOutcome } from "./docx-ops.js";
import { spliceWithReferences } from "./xlsx-structure-shift.js";

type ExcelJSModule = typeof import("@excel.js/exceljs");
type Workbook = InstanceType<ExcelJSModule["Workbook"]>;
type Worksheet = ReturnType<Workbook["addWorksheet"]>;
type Cell = ReturnType<Worksheet["getCell"]>;

export type XlsxLibraryOp =
  | {
      op: "insert_rows";
      sheet?: string;
      at: number;
      count: number;
      rows: Array<Array<string | number | boolean | null>>;
    }
  | { op: "delete_rows"; sheet?: string; at: number; count: number }
  | { op: "insert_cols"; sheet?: string; at: number | string; count: number }
  | { op: "delete_cols"; sheet?: string; at: number | string; count: number }
  | {
      op: "add_sheet";
      name: string;
      columns: string[];
      rows: Array<Array<string | number | boolean | null>>;
    }
  | { op: "rename_sheet"; sheet: string; name: string }
  | { op: "copy_style"; sheet?: string; from: string; to: string }
  | { op: "number_format"; sheet?: string; range: string; numFmt: string };

export const XLSX_LIBRARY_OPS = new Set([
  "insert_rows",
  "delete_rows",
  "insert_cols",
  "delete_cols",
  "add_sheet",
  "rename_sheet",
  "copy_style",
  "number_format"
]);

/** What a library round-trip would not preserve. */
export function xlsxRoundTripRisks(pkg: OoxmlPackage): string[] {
  const names = pkg.names();
  const risks: string[] = [];
  if (names.some((n) => n.startsWith("xl/charts/"))) risks.push("charts");
  if (names.some((n) => n.startsWith("xl/pivotTables/") || n.startsWith("xl/pivotCache/")))
    risks.push("pivot tables");
  if (names.some((n) => n.startsWith("xl/media/") || n.startsWith("xl/drawings/")))
    risks.push("pictures/drawings");
  if (names.includes("xl/vbaProject.bin")) risks.push("macros (VBA)");
  if (names.some((n) => n.startsWith("xl/externalLinks/"))) risks.push("external links");
  if (names.some((n) => n.startsWith("xl/tables/"))) risks.push("Excel tables");
  if (
    names.some(
      (n) =>
        /^xl\/worksheets\/sheet\d+\.xml$/.test(n) && /<dataValidations\b/.test(pkg.text(n) ?? "")
    )
  )
    risks.push("data validation");
  return risks;
}

/** `<dir>/<stem> (edited).<ext>` — never overwrites an existing file. */
export function editedCopyPath(abs: string, exists: (candidate: string) => boolean): string {
  const ext = path.extname(abs);
  const stem = abs.slice(0, abs.length - ext.length);
  let candidate = `${stem} (edited)${ext}`;
  for (let n = 2; exists(candidate) && n < 100; n++) candidate = `${stem} (edited ${n})${ext}`;
  return candidate;
}

function sheetOf(workbook: Workbook, name?: string): Worksheet | string {
  if (!name) return workbook.worksheets[0] ?? "workbook has no sheets";
  return (
    workbook.worksheets.find((ws) => String(ws.name).toLowerCase() === name.trim().toLowerCase()) ??
    `sheet "${name}" not found (sheets: ${workbook.worksheets.map((ws) => ws.name).join(", ")})`
  );
}

function colNumber(at: number | string): number {
  return typeof at === "number" ? at : columnIndex(String(at).toUpperCase());
}

function cellsOf(range: string): Array<{ row: number; col: number }> {
  const m = /^([A-Z]{1,3})(\d+)(?::([A-Z]{1,3})(\d+))?$/i.exec(range.trim());
  if (!m) return [];
  const c1 = columnIndex(m[1]!.toUpperCase());
  const r1 = Number(m[2]);
  const c2 = m[3] ? columnIndex(m[3].toUpperCase()) : c1;
  const r2 = m[4] ? Number(m[4]) : r1;
  const out: Array<{ row: number; col: number }> = [];
  for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++)
    for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) out.push({ row: r, col: c });
  return out.slice(0, 20_000);
}

/** A cell's style as a detached copy, or null for a cell that has none. */
function styleOf(cell: Cell | undefined): Record<string, unknown> | null {
  if (!cell || !isRecord(cell.style) || Object.keys(cell.style).length === 0) return null;
  return structuredClone(cell.style);
}

/**
 * Like Excel, inserted columns look like the column to their left (the right
 * neighbour at column 1): cell style per row, and the width.
 */
function inheritColumnFormat(ws: Worksheet, start: number, count: number): void {
  const source = start > 1 ? start - 1 : start + count;
  for (let r = 1; r <= ws.rowCount; r++) {
    const style = styleOf(ws.findCell(r, source));
    if (style) for (let c = start; c < start + count; c++) ws.getCell(r, c).style = style;
  }
  const width = ws.getColumn(source).width;
  if (width !== undefined)
    for (let c = start; c < start + count; c++) ws.getColumn(c).width = width;
}

/** Inserted rows look like the row above (the row below at row 1): cell style per column, and the height. */
function inheritRowFormat(ws: Worksheet, start: number, count: number): void {
  const sourceRow = ws.getRow(start > 1 ? start - 1 : start + count);
  sourceRow.eachCell((cell, col) => {
    const style = styleOf(cell);
    if (style) for (let r = start; r < start + count; r++) ws.getCell(r, col).style = style;
  });
  if (sourceRow.height !== undefined)
    for (let r = start; r < start + count; r++) ws.getRow(r).height = sourceRow.height;
}

export function applyXlsxLibraryOp(workbook: Workbook, op: XlsxLibraryOp): OpOutcome {
  if (op.op === "add_sheet") {
    if (workbook.worksheets.some((ws) => String(ws.name).toLowerCase() === op.name.toLowerCase())) {
      return { ok: false, reason: `sheet "${op.name}" already exists` };
    }
    const ws = workbook.addWorksheet(op.name.slice(0, 31));
    if (op.columns.length) ws.addRow(op.columns);
    for (const row of op.rows) ws.addRow(row);
    return {
      ok: true,
      summary: `added sheet "${op.name}" (${op.rows.length} row(s))`,
      formulaText: formulaTextCells(ws.name, op.rows, op.columns.length ? 1 : 0)
    };
  }
  if (op.op === "rename_sheet") {
    const ws = sheetOf(workbook, op.sheet);
    if (typeof ws === "string") return { ok: false, reason: ws };
    const before = ws.name;
    ws.name = op.name.slice(0, 31);
    return {
      ok: true,
      summary: `renamed sheet "${before}" → "${ws.name}" (formulas referring to the old name are not rewritten)`
    };
  }
  const ws = sheetOf(workbook, op.sheet);
  if (typeof ws === "string") return { ok: false, reason: ws };
  switch (op.op) {
    case "insert_rows": {
      const inserted = op.rows.length || op.count;
      const note = spliceWithReferences(
        workbook,
        ws,
        { axis: "row", kind: "insert", at: op.at, count: inserted },
        () =>
          ws.spliceRows(
            op.at,
            0,
            ...(op.rows.length ? op.rows : Array.from({ length: inserted }, () => []))
          )
      );
      inheritRowFormat(ws, op.at, inserted);
      return {
        ok: true,
        summary: `${ws.name}: inserted ${inserted} row(s) at row ${op.at}${note}`,
        formulaText: formulaTextCells(ws.name, op.rows, op.at - 1)
      };
    }
    case "delete_rows": {
      const note = spliceWithReferences(
        workbook,
        ws,
        { axis: "row", kind: "delete", at: op.at, count: op.count },
        () => ws.spliceRows(op.at, op.count)
      );
      return {
        ok: true,
        summary: `${ws.name}: deleted ${op.count} row(s) from row ${op.at}${note}`
      };
    }
    case "insert_cols": {
      const start = colNumber(op.at);
      const note = spliceWithReferences(
        workbook,
        ws,
        { axis: "col", kind: "insert", at: start, count: op.count },
        () => ws.spliceColumns(start, 0, ...Array.from({ length: op.count }, () => []))
      );
      inheritColumnFormat(ws, start, op.count);
      return {
        ok: true,
        summary: `${ws.name}: inserted ${op.count} column(s) at column ${op.at}${note}`
      };
    }
    case "delete_cols": {
      const start = colNumber(op.at);
      const note = spliceWithReferences(
        workbook,
        ws,
        { axis: "col", kind: "delete", at: start, count: op.count },
        () => ws.spliceColumns(start, op.count)
      );
      return {
        ok: true,
        summary: `${ws.name}: deleted ${op.count} column(s) from column ${op.at}${note}`
      };
    }
    case "copy_style": {
      const source = cellsOf(op.from)[0];
      const targets = cellsOf(op.to);
      if (!source || !targets.length)
        return { ok: false, reason: "copy_style needs from (a cell) and to (a cell or range)" };
      const style = ws.getCell(source.row, source.col).style;
      for (const t of targets)
        ws.getCell(t.row, t.col).style = JSON.parse(JSON.stringify(style)) as typeof style;
      return {
        ok: true,
        summary: `${ws.name}: style of ${op.from} copied to ${op.to} (${targets.length} cell(s))`
      };
    }
    case "number_format": {
      const targets = cellsOf(op.range);
      if (!targets.length)
        return { ok: false, reason: `"${op.range}" is not a cell range like C2:C20` };
      for (const t of targets) ws.getCell(t.row, t.col).numFmt = op.numFmt;
      return { ok: true, summary: `${ws.name}: number format ${op.numFmt} on ${op.range}` };
    }
  }
}

export async function loadWorkbook(bytes: Buffer): Promise<Workbook> {
  const mod = (await import("@excel.js/exceljs")) as ExcelJSModule & { default?: ExcelJSModule };
  const ExcelJS = mod.default ?? mod;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes);
  return workbook;
}
