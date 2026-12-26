/**
 * Structural workbook ops through ExcelJS: insert/delete rows and columns, add/rename sheets, copy styles,
 * number formats. A library round-trip cannot keep every part, so a preflight
 * round-trips the untouched file and compares what comes out. If anything would
 * be lost or rewritten, the result is written beside the original as
 * `<name> (edited).xlsx` — never a silent loss.
 */

import path from "node:path";

import { isRecord } from "../../utils/unknown-record.js";
import { columnIndex } from "../../utils/document-ref.js";
import { formulaTextCells } from "../office-formula-text.js";
import { OoxmlPackage } from "./ooxml-package.js";
import type { OpOutcome } from "./docx-ops.js";
import { MAX_COLUMN, MAX_ROW } from "./xlsx-formula-shift.js";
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

/** Where a structural op changes what a reference reads, on the sheet as the op finds it. */
export function changedRegion(
  workbook: Workbook,
  op: XlsxLibraryOp
): { sheet: Worksheet; r1: number; r2: number; c1: number; c2: number } | null {
  if (op.op === "rename_sheet" || op.op === "copy_style" || op.op === "number_format") return null;
  const sheet = sheetOf(workbook, op.op === "add_sheet" ? op.name.slice(0, 31) : op.sheet);
  if (typeof sheet === "string") return null;
  const all = { sheet, r1: 1, r2: MAX_ROW, c1: 1, c2: MAX_COLUMN };
  if (op.op === "add_sheet") return all;
  // A range that lost cells to a delete may now end one row or column before it.
  const from = (at: number) => (op.op.startsWith("delete") ? Math.max(1, at - 1) : at);
  return op.op === "insert_rows" || op.op === "delete_rows"
    ? { ...all, r1: from(op.at) }
    : { ...all, c1: from(colNumber(op.at)) };
}

/**
 * Parts the library rebuilds or omits without losing anything the user made.
 * Printer settings are the driver's state; the page setup is in the sheet.
 */
const REBUILT_PARTS =
  /(?:\/|\.rels|\[Content_Types\]\.xml|xl\/calcChain\.xml|xl\/sharedStrings\.xml|docProps\/thumbnail\.\w+|xl\/printerSettings\/[^/]+\.bin)$/;

/** Parts of a package by content type: the library renumbers part names, so names alone do not compare. */
function partsByType(pkg: OoxmlPackage): Map<string, string[]> {
  const types = pkg.text("[Content_Types].xml") ?? "";
  const declared = new Map<string, string>(
    [...types.matchAll(/<(?:Default|Override)\b[^>]*>/g)].flatMap((m) => {
      const key = /\b(?:Extension|PartName)="([^"]*)"/.exec(m[0])?.[1];
      const type = /\bContentType="([^"]*)"/.exec(m[0])?.[1];
      return key && type ? [[key.toLowerCase(), type] as const] : [];
    })
  );
  const byType = new Map<string, string[]>();
  for (const name of pkg.names()) {
    if (REBUILT_PARTS.test(name)) continue;
    if (name === "docProps/custom.xml" && !/<property\b/.test(pkg.text(name) ?? "")) continue;
    const lower = name.toLowerCase();
    const extension = lower.slice(lower.lastIndexOf(".") + 1);
    const type = declared.get(`/${lower}`) ?? declared.get(extension) ?? extension;
    byType.set(type, [...(byType.get(type) ?? []), name]);
  }
  return byType;
}

/** How a lost part is named to the model: its folder, or its file name at the top of `xl/`. */
function partLabel(name: string): string {
  const segments = name.split("/");
  if (segments[0] === "customXml") return "customXml";
  const folder = segments.at(-2);
  if (folder && folder !== "xl" && folder !== "docProps") return folder;
  return segments.at(-1)!.replace(/\d*\.\w+$/, "");
}

/** `extLst` entries of all sheets, counted by their URI. */
function sheetExtensions(pkg: OoxmlPackage): Map<string, number> {
  const counts = new Map<string, number>();
  for (const name of pkg.names()) {
    if (!/^xl\/(?:worksheets|chartsheets)\/[^/]+\.xml$/.test(name)) continue;
    for (const m of (pkg.text(name) ?? "").matchAll(/<(?:\w+:)?ext\b[^>]*\buri="([^"]*)"/g))
      counts.set(m[1]!, (counts.get(m[1]!) ?? 0) + 1);
  }
  return counts;
}

/** Parts the library keeps but rewrites, or whose ranges a splice does not follow. */
function rewrittenContent(pkg: OoxmlPackage): string[] {
  const names = pkg.names();
  const found: string[] = [];
  if (names.some((n) => /^xl\/(?:media\/|drawings\/drawing[^/]*\.xml$)/.test(n)))
    found.push("pictures/drawings");
  if (names.some((n) => n.startsWith("xl/tables/"))) found.push("Excel tables");
  if (
    names.some(
      (n) =>
        /^xl\/worksheets\/sheet\d+\.xml$/.test(n) && /<dataValidations\b/.test(pkg.text(n) ?? "")
    )
  )
    found.push("data validation");
  return found;
}

/** What a library round-trip of this workbook would not preserve. */
export async function xlsxRoundTripRisks(original: Buffer): Promise<string[]> {
  const before = OoxmlPackage.openBytes(new Uint8Array(original));
  const workbook = await loadWorkbook(original);
  const after = OoxmlPackage.openBytes(new Uint8Array(await workbook.xlsx.writeBuffer()));
  const kept = partsByType(after);
  const lost = [...partsByType(before)].flatMap(([type, names]) =>
    names.length > (kept.get(type)?.length ?? 0) ? names.map(partLabel) : []
  );
  const extensions = sheetExtensions(after);
  if ([...sheetExtensions(before)].some(([uri, count]) => count > (extensions.get(uri) ?? 0)))
    lost.push("sheet extensions (extLst)");
  return [...new Set([...lost, ...rewrittenContent(before)])];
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

/**
 * Cells one style op may touch: each one is materialized in the sheet, so a
 * whole-sheet range would exhaust memory.
 * @provenance cap
 */
const MAX_STYLED_CELLS = 20_000;

/** The first cells of a range, row by row, and how many cells the whole range has. */
function cellsOf(range: string): { cells: Array<{ row: number; col: number }>; total: number } {
  const m = /^([A-Z]{1,3})(\d+)(?::([A-Z]{1,3})(\d+))?$/i.exec(range.trim());
  if (!m) return { cells: [], total: 0 };
  const c1 = columnIndex(m[1]!.toUpperCase());
  const r1 = Number(m[2]);
  const c2 = m[3] ? columnIndex(m[3].toUpperCase()) : c1;
  const r2 = m[4] ? Number(m[4]) : r1;
  const total = (Math.abs(r2 - r1) + 1) * (Math.abs(c2 - c1) + 1);
  const cells: Array<{ row: number; col: number }> = [];
  for (let r = Math.min(r1, r2); r <= Math.max(r1, r2) && cells.length < MAX_STYLED_CELLS; r++)
    for (let c = Math.min(c1, c2); c <= Math.max(c1, c2) && cells.length < MAX_STYLED_CELLS; c++)
      cells.push({ row: r, col: c });
  return { cells, total };
}

/** Says which part of a range a capped op left untouched. */
function cappedNote({ cells, total }: ReturnType<typeof cellsOf>): string {
  const last = cells.at(-1);
  return last && total > cells.length
    ? ` — INCOMPLETE: only the first ${cells.length} of ${total} cells (row by row, up to row ${last.row}); send the rest as further ranges`
    : "";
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

/** Rows or columns inserted / deleted, with the references to them moved along. */
function applySpliceOp(
  workbook: Workbook,
  ws: Exclude<ReturnType<typeof sheetOf>, string>,
  op: Extract<XlsxLibraryOp, { op: "insert_rows" | "delete_rows" | "insert_cols" | "delete_cols" }>
): OpOutcome {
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
  }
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
    case "insert_rows":
    case "delete_rows":
    case "insert_cols":
    case "delete_cols":
      return applySpliceOp(workbook, ws, op);
    case "copy_style": {
      const source = cellsOf(op.from).cells[0];
      const targets = cellsOf(op.to);
      if (!source || !targets.total)
        return { ok: false, reason: "copy_style needs from (a cell) and to (a cell or range)" };
      const style = ws.getCell(source.row, source.col).style;
      for (const t of targets.cells)
        ws.getCell(t.row, t.col).style = JSON.parse(JSON.stringify(style)) as typeof style;
      return {
        ok: true,
        summary: `${ws.name}: style of ${op.from} copied to ${op.to} (${targets.cells.length} cell(s))${cappedNote(targets)}`
      };
    }
    case "number_format": {
      const targets = cellsOf(op.range);
      if (!targets.total)
        return { ok: false, reason: `"${op.range}" is not a cell range like C2:C20` };
      for (const t of targets.cells) ws.getCell(t.row, t.col).numFmt = op.numFmt;
      return {
        ok: true,
        summary: `${ws.name}: number format ${op.numFmt} on ${op.range}${cappedNote(targets)}`
      };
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
