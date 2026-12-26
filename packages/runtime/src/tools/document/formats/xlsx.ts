/**
 * XLSX reader — one sheet unit per worksheet, every row addressed.
 *
 * Fidelity rules: rich text, errors,
 * hyperlinks, formulas (+ shared) and dates are unwrapped (never
 * `[object Object]`); `numFmt` drives display text while the raw value travels
 * alongside; hidden sheets/rows/columns are kept and marked; empty rows keep
 * their row numbers (they are simply absent); merged ranges render once;
 * formulas without a cached result show their text marked `uncalculated`;
 * workbooks past the cell limit are read up to it and marked `partial`.
 */

import { asScalarString } from "../../../utils/unknown-record.js";
import { columnLetters, formatRange } from "../../../utils/document-ref.js";
import { detectHeaderRowIndex, tableToMarkdown } from "../table-render.js";
import type { DocumentTable, DocumentTableRow, DocumentUnit } from "../types.js";
import {
  formatDateCode,
  formatNumberCode,
  isDateFormat,
  resolveNumFmt
} from "./xlsx-number-format.js";

export const MAX_SPREADSHEET_CELLS = 1_000_000; // @provenance cap

type RawCell = string | number | boolean | null;

interface CellReading {
  display: string;
  raw: RawCell;
  uncalculated?: boolean;
}

function isoDate(date: Date): string {
  if (Number.isNaN(date.getTime())) return "";
  const iso = date.toISOString();
  return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso.replace(".000Z", "Z");
}

function scalar(value: unknown, numFmt: string | number | undefined): CellReading {
  if (value === null || value === undefined) return { display: "", raw: null };
  if (value instanceof Date) {
    const fmt = resolveNumFmt(numFmt);
    return {
      display: isDateFormat(fmt) ? formatDateCode(value, fmt) : isoDate(value),
      raw: isoDate(value)
    };
  }
  if (typeof value === "number") {
    // A serial under a date code exceljs did not materialize (locale-dependent
    // built-ins, custom codes): 1900 date system, day 0 = 1899-12-30.
    const fmt = resolveNumFmt(numFmt);
    if (isDateFormat(fmt) && value >= 0 && value < 2_958_466) {
      return {
        display: formatDateCode(new Date(Date.UTC(1899, 11, 30) + value * 86_400_000), fmt),
        raw: value
      };
    }
    return { display: formatNumberCode(value, numFmt), raw: value };
  }
  if (typeof value === "boolean") return { display: value ? "TRUE" : "FALSE", raw: value };
  if (typeof value === "string") return { display: value, raw: value };
  return { display: "", raw: null };
}

/** Unwrap every exceljs cell value shape. */
export function readCellValue(value: unknown, numFmt?: string | number): CellReading {
  if (value === null || value === undefined) return { display: "", raw: null };
  if (typeof value !== "object" || value instanceof Date) return scalar(value, numFmt);
  const record = value as Record<string, unknown>;
  if (Array.isArray(record.richText)) {
    const text = (record.richText as Array<{ text?: unknown }>)
      .map((run) => (typeof run?.text === "string" ? run.text : ""))
      .join("");
    return { display: text, raw: text };
  }
  if (typeof record.error === "string") return { display: record.error, raw: record.error };
  if ("formula" in record || "sharedFormula" in record) {
    const formula = asScalarString(record.formula ?? record.sharedFormula);
    const result = record.result;
    if (result === undefined || result === null) {
      return { display: `=${formula}`, raw: `=${formula}`, uncalculated: true };
    }
    if (typeof result === "object" && !(result instanceof Date)) {
      return readCellValue(result, numFmt);
    }
    return scalar(result, numFmt);
  }
  if ("hyperlink" in record || "text" in record) {
    const text = record.text;
    if (typeof text === "string") return { display: text, raw: text };
    if (text && typeof text === "object") return readCellValue(text, numFmt);
    const link = asScalarString(record.hyperlink);
    return { display: link, raw: link };
  }
  return { display: "", raw: null };
}

export interface XlsxReadResult {
  units: DocumentUnit[];
  partial: boolean;
  /** Formula cells with no cached result (count). */
  uncalculated: number;
}

interface WorksheetLike {
  name: string;
  state?: string;
  rowCount: number;
  columnCount: number;
  findRow(index: number):
    | {
        hidden?: boolean;
        cellCount: number;
        getCell(col: number): {
          value: unknown;
          numFmt?: string;
          isMerged?: boolean;
          master?: { address: string };
          address: string;
          formula?: string;
        };
      }
    | undefined;
  getColumn(index: number): { hidden?: boolean };
}

/** A shared-formula follower names its anchor cell; read it with the formula it stands for. */
function ownFormulaValue(cell: { value: unknown; formula?: string }): unknown {
  const value = cell.value;
  if (!value || typeof value !== "object" || !("sharedFormula" in value) || !cell.formula)
    return value;
  return { formula: cell.formula, result: (value as { result?: unknown }).result };
}

/** The non-empty rows of a sheet, read until the workbook's cell budget runs out. */
function readSheetRows(
  worksheet: WorksheetLike,
  budget: { cells: number }
): {
  rows: DocumentTableRow[];
  hiddenRows: number[];
  lastCol: number;
  partial: boolean;
  uncalculated: number;
} {
  const rows: DocumentTableRow[] = [];
  const hiddenRows: number[] = [];
  let partial = false;
  let uncalculated = 0;
  let lastCol = 0;
  const colCount = Math.max(0, worksheet.columnCount);
  for (let r = 1; r <= worksheet.rowCount; r++) {
    const row = worksheet.findRow(r);
    if (!row) continue;
    const cells: string[] = [];
    const raw: RawCell[] = [];
    let any = false;
    const rowCols = Math.min(colCount, row.cellCount);
    for (let c = 1; c <= rowCols; c++) {
      budget.cells -= 1;
      const cell = row.getCell(c);
      // Merged ranges render once: only the master cell carries the value.
      const mergedChild = cell.isMerged && cell.master && cell.master.address !== cell.address;
      const reading = mergedChild
        ? { display: "", raw: null }
        : readCellValue(ownFormulaValue(cell), cell.numFmt);
      if ("uncalculated" in reading && reading.uncalculated) uncalculated += 1;
      cells.push(reading.display);
      raw.push(reading.raw);
      if (reading.display !== "") {
        any = true;
        lastCol = Math.max(lastCol, c);
      }
    }
    if (any) {
      if (row.hidden) hiddenRows.push(r);
      rows.push({ row: r, ref: "", cells, raw });
    }
    if (budget.cells <= 0) {
      partial = r < worksheet.rowCount;
      break;
    }
  }
  return { rows, hiddenRows, lastCol, partial, uncalculated };
}

/** Cut every row to the used width, keep informative raw values and give it its ref. */
function addressRows(rows: DocumentTableRow[], lastCol: number, quoted: string): void {
  for (const row of rows) {
    row.cells = row.cells.slice(0, lastCol);
    const rawValues = row.raw?.slice(0, lastCol);
    // Keep raw values only where they carry information beyond the display text.
    if (
      rawValues &&
      !rawValues.every((value, i) => value === null || String(value) === row.cells[i])
    ) {
      row.raw = rawValues;
    } else {
      delete row.raw;
    }
    row.ref = `${quoted}!${formatRange({ firstRow: row.row, lastRow: row.row, firstCol: 1, lastCol })}`;
  }
}

/** The table sidecar of a sheet: its range, header row and hidden rows / columns. */
function sheetTable(
  worksheet: WorksheetLike,
  sheet: { name: string; index: number },
  rows: DocumentTableRow[],
  hiddenRows: number[],
  columns: string[]
): { table: DocumentTable; range: string } {
  const lastCol = columns.length;
  const hiddenColumns = columns.filter((_, i) => worksheet.getColumn(i + 1).hidden === true);
  const headerIndex = detectHeaderRowIndex(rows);
  const range = formatRange({
    firstRow: rows[0]!.row,
    lastRow: rows[rows.length - 1]!.row,
    firstCol: 1,
    lastCol
  });
  const table: DocumentTable = {
    sheet: sheet.name,
    range,
    index: sheet.index,
    columns,
    rows,
    ...(headerIndex !== undefined
      ? { headerRow: rows[headerIndex]!.row, headers: rows[headerIndex]!.cells }
      : {}),
    ...(hiddenRows.length ? { hiddenRows } : {}),
    ...(hiddenColumns.length ? { hiddenColumns } : {})
  };
  return { table, range };
}

/** Read one worksheet into an addressed sheet unit (or null when it is empty). */
function readWorksheet(
  worksheet: WorksheetLike,
  sheetIndex: number,
  budget: { cells: number }
): { unit: DocumentUnit | null; partial: boolean; uncalculated: number } {
  const { rows, hiddenRows, lastCol, partial, uncalculated } = readSheetRows(worksheet, budget);
  if (rows.length === 0) return { unit: null, partial, uncalculated };
  const columns = Array.from({ length: lastCol }, (_, i) => columnLetters(i + 1));
  const name = String(worksheet.name ?? `Sheet${sheetIndex}`);
  const quoted = /^[A-Za-z0-9_.]+$/.test(name) ? name : `'${name.replace(/'/g, "''")}'`;
  addressRows(rows, lastCol, quoted);
  const { table, range } = sheetTable(
    worksheet,
    { name, index: sheetIndex },
    rows,
    hiddenRows,
    columns
  );
  const hidden = worksheet.state === "hidden" || worksheet.state === "veryHidden";
  const notes = [
    hidden ? "[hidden sheet]" : "",
    partial
      ? "[partial: the workbook cell limit stopped this sheet — later rows were not read]"
      : ""
  ].filter(Boolean);
  const text = [...notes, tableToMarkdown(table)].join("\n");
  return {
    unit: {
      kind: "sheet",
      index: sheetIndex,
      title: name,
      ref: `${quoted}!${range}`,
      text,
      tables: [table],
      ...(hidden ? { hidden: true } : {}),
      ...(partial ? { partial: true } : {})
    },
    partial,
    uncalculated
  };
}

export async function readXlsxUnits(filePath: string): Promise<XlsxReadResult> {
  // Typed as a plain string so the optional dependency stays out of the type graph.
  const exceljsPackage: string = "@excel.js/exceljs";
  const ExcelJS = await import(exceljsPackage).then(
    (m: { default?: unknown }) => (m.default ?? m) as { Workbook: new () => unknown }
  );
  const workbook = new ExcelJS.Workbook() as {
    xlsx: { readFile(file: string): Promise<unknown> };
    worksheets: WorksheetLike[];
  };
  await workbook.xlsx.readFile(filePath);
  const budget = { cells: MAX_SPREADSHEET_CELLS };
  const units: DocumentUnit[] = [];
  let partial = false;
  let uncalculated = 0;
  let sheetIndex = 0;
  for (const worksheet of workbook.worksheets) {
    sheetIndex += 1;
    if (budget.cells <= 0) {
      partial = true;
      units.push({
        kind: "sheet",
        index: sheetIndex,
        title: String(worksheet.name),
        text: "[partial: not read — the workbook cell limit was reached before this sheet]",
        partial: true
      });
      continue;
    }
    const read = readWorksheet(worksheet, sheetIndex, budget);
    partial ||= read.partial;
    uncalculated += read.uncalculated;
    if (read.unit) units.push(read.unit);
  }
  if (uncalculated > 0 && units[0]) {
    units[0] = {
      ...units[0],
      text: `[${uncalculated} formula cell(s) have no cached result — shown as =FORMULA (uncalculated)]\n${units[0].text}`
    };
  }
  return { units, partial, uncalculated };
}
