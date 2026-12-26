/**
 * Shared table/cell coerce for Word and Excel specs.
 * Local models stringify arrays and send {key,label} columns — one normalizer.
 */

import { coerceLooseJsonValue, exactScalarFromText } from "../agent/dialect/tool-arg-json.js";
import { OFFICE_LIMITS } from "./definitions/office-spec-limits.js";
import type { OfficeDroppedItem } from "./office-dropped.js";
import { truncate } from "../utils/text-utils.js";
import { isRecord, asScalarString } from "../utils/unknown-record.js";
import { trimEnds, trimTrailing } from "../utils/char-trim.js";

/** Table theme — same fields as DocumentTheme; kept here to avoid import cycles. */
export interface OfficeTableTheme {
  headerFill?: string;
  headerColor?: string;
  zebraFill?: string;
  borderColor?: string;
  font?: string;
  fontSize?: number;
}

export function coerceObject(value: unknown): Record<string, unknown> | null {
  const coerced = coerceLooseJsonValue(value);
  return isRecord(coerced) ? coerced : null;
}

export function coerceArray(value: unknown): unknown[] {
  const coerced = coerceLooseJsonValue(value);
  return Array.isArray(coerced) ? coerced : [];
}

const MAX_TITLE_FILE_STEM_CHARS = 80; // @provenance cap
/** Path separators plus characters macOS, Linux or Windows reject in a file name. */
const FILE_NAME_HAZARD_RUN = /\s*[<>:"/\\|?*\u0000-\u001f\u007f]+\s*/g;
const WINDOWS_RESERVED_STEM = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

/**
 * File stem for a deliverable the model titled but did not give a `path`.
 * The user named it ("Angebot Wartung", "Kostenbericht 2025"), so the name
 * keeps their casing and spacing; only path separators and characters invalid
 * in file names are replaced (a hyphen between words, a space next to one).
 * Leading dots never make a hidden file, trailing dots/spaces never survive.
 */
export function titleFileStem(raw: string, fallback: string): string {
  const cleaned = trimEnds(
    raw
      .normalize("NFC")
      .replace(FILE_NAME_HAZARD_RUN, (run) => (/\s/.test(run) ? " " : "-"))
      .replace(/\s+/g, " "),
    ".-",
    true
  );
  const stem = trimTrailing(
    Array.from(cleaned).slice(0, MAX_TITLE_FILE_STEM_CHARS).join(""),
    ".-",
    true
  );
  return stem && !WINDOWS_RESERVED_STEM.test(stem) ? stem : fallback;
}

/** 0-based {row, col} → "B7" style spreadsheet address. */
export function formatA1CellRef(row: number, col: number): string {
  let n = col + 1;
  let letters = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return `${letters}${row + 1}`;
}

export type OfficeCellValue = string | number | boolean | null;

export interface OfficeRichCell {
  value?: OfficeCellValue;
  formula?: string;
  bold?: boolean;
  italic?: boolean;
  fontSize?: number;
  fontColor?: string;
  fill?: string;
  numFmt?: string;
  wrap?: boolean;
  align?: "left" | "center" | "right";
  link?: string;
}

export type OfficeSheetCell = OfficeCellValue | OfficeRichCell;

const COLUMN_LABEL_KEYS = ["label", "header", "title", "name", "key", "id"] as const;
const COLUMN_LOOKUP_KEYS = ["key", "id", "label", "header", "title", "name"] as const;

/** A text cell becomes a number/boolean only when it prints back exactly ("3" → 3; "2.0", "007", "12,5" stay text). */
export function coerceCell(cell: unknown): OfficeCellValue {
  if (typeof cell === "string") {
    const scalar = exactScalarFromText(cell);
    return scalar === undefined ? cell : scalar;
  }
  return cell === null || ["number", "boolean"].includes(typeof cell)
    ? (cell as OfficeCellValue)
    : asScalarString(cell);
}

export function coerceSheetCell(cell: unknown): OfficeSheetCell {
  const record = coerceObject(cell);
  if (!record) return coerceCell(cell);
  const hasRich =
    typeof record.formula === "string" ||
    typeof record.bold === "boolean" ||
    typeof record.italic === "boolean" ||
    typeof record.numFmt === "string" ||
    typeof record.fill === "string" ||
    typeof record.link === "string" ||
    typeof record.fontColor === "string" ||
    typeof record.align === "string" ||
    typeof record.wrap === "boolean" ||
    typeof record.fontSize === "number";
  if (!hasRich && record.value === undefined) return coerceCell(cell);
  const align =
    record.align === "left" || record.align === "center" || record.align === "right"
      ? record.align
      : undefined;
  const out: OfficeRichCell = {};
  if (record.value !== undefined) out.value = coerceCell(record.value);
  if (typeof record.formula === "string" && record.formula.trim()) {
    out.formula = record.formula.trim().replace(/^=/, "");
  }
  if (typeof record.bold === "boolean") out.bold = record.bold;
  if (typeof record.italic === "boolean") out.italic = record.italic;
  if (typeof record.fontSize === "number") out.fontSize = record.fontSize;
  if (typeof record.fontColor === "string") out.fontColor = record.fontColor;
  if (typeof record.fill === "string") out.fill = record.fill;
  if (typeof record.numFmt === "string") out.numFmt = record.numFmt;
  if (typeof record.wrap === "boolean") out.wrap = record.wrap;
  if (align) out.align = align;
  if (typeof record.link === "string" && record.link.trim()) out.link = record.link.trim();
  return out;
}

/** A text cell that reads like a formula: the cell address with sheet, and what it holds. */
export interface FormulaTextCell {
  ref: string;
  text: string;
}

/**
 * Formula-looking cells named in one result.
 * @provenance cap
 */
const MAX_FORMULA_TEXT_LISTED = 10;
/**
 * Longest cell text quoted in the result sentence.
 * @provenance cap
 */
const MAX_FORMULA_TEXT_QUOTED = 40;

const FORMULA_FUNCTION_CALL = /^=\s*\p{L}[\p{L}\p{N}._]*\(/u;
const FORMULA_CELL_REFERENCE = /^=\s*(?:[\p{L}\p{N}_.']+!)?\$?[A-Z]{1,3}\$?\d+(?![\p{L}\p{N}])/u;
const FORMULA_PAREN_ARITHMETIC = /^=\s*[-+]?\([^)]*[-+*/^%\d][^)]*\)/u;

/**
 * Plain text that is shaped like a formula: "=" then a function call
 * (any locale's name), a cell reference or parenthesised arithmetic. Pure
 * structure, so "=", "== Teil 1 ==" and "=> Weiter" stay ordinary text.
 */
export function looksLikeFormulaText(text: string): boolean {
  return (
    FORMULA_FUNCTION_CALL.test(text) ||
    FORMULA_CELL_REFERENCE.test(text) ||
    FORMULA_PAREN_ARITHMETIC.test(text)
  );
}

/**
 * Text cells of `rows` that look like formulas. `firstRow` is the 0-based
 * sheet row of `rows[0]`; cells written as {formula} never count.
 */
export function formulaTextCells(
  sheet: string,
  rows: ReadonlyArray<ReadonlyArray<OfficeSheetCell | undefined>>,
  firstRow: number
): FormulaTextCell[] {
  const found: FormulaTextCell[] = [];
  rows.forEach((cells, r) =>
    cells.forEach((cell, c) => {
      const text =
        typeof cell === "string"
          ? cell
          : cell && typeof cell === "object" && cell.formula === undefined
            ? cell.value
            : undefined;
      if (typeof text === "string" && looksLikeFormulaText(text))
        found.push({ ref: `${sheet}!${formatA1CellRef(firstRow + r, c)}`, text });
    })
  );
  return found;
}

/** The structured field and the one model-facing sentence for formula-looking text cells, or null. */
export function formulaTextReport(
  cells: readonly FormulaTextCell[],
  formulaForm: "cell" | "set"
): { refs: string[]; sentence: string } | null {
  if (cells.length === 0) return null;
  const listed = cells.slice(0, MAX_FORMULA_TEXT_LISTED);
  const shown = listed
    .map((cell) => `${cell.ref} ${JSON.stringify(truncate(cell.text, MAX_FORMULA_TEXT_QUOTED))}`)
    .join(", ");
  const more = cells.length > listed.length ? `, +${cells.length - listed.length} more` : "";
  const example = listed[0]!.text.replace(/^=\s*/, "");
  const form =
    formulaForm === "set"
      ? `use a set op with {ref, formula: ${JSON.stringify(example)}}`
      : `write it as {formula: ${JSON.stringify(example)}}`;
  const many = cells.length > 1;
  return {
    refs: listed.map((cell) => cell.ref),
    sentence: `${cells.length} cell${many ? "s hold" : " holds"} text that starts with "=" (${shown}${more}); ${many ? "they stay" : "it stays"} text. To make ${many ? "one" : "it"} a formula, ${form}.`
  };
}

function columnLabel(entry: unknown): string | null {
  if (typeof entry === "string" || typeof entry === "number") return String(entry);
  const record = coerceObject(entry);
  if (!record) return null;
  for (const key of COLUMN_LABEL_KEYS) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number") return String(value);
  }
  return null;
}

function columnLookupCandidates(entry: unknown): string[] {
  const candidates: string[] = [];
  if (typeof entry === "string" || typeof entry === "number") candidates.push(String(entry));
  const record = coerceObject(entry);
  if (record) {
    for (const key of COLUMN_LOOKUP_KEYS) {
      const value = record[key];
      if (typeof value === "string" && value.trim()) candidates.push(value.trim());
    }
  }
  return candidates;
}

interface NormalizedRow {
  cells: OfficeSheetCell[];
  /** Keys of a keyed row that name no column — their values are not written. */
  unknownKeys: string[];
}

/** Cells of a keyed row in column order, or null when no key names a column. */
function normalizeRowObject(
  row: Record<string, unknown>,
  lookupCandidates: string[][]
): NormalizedRow | null {
  const lowerCaseIndex = new Map(Object.keys(row).map((key) => [key.toLowerCase(), key]));
  const matched = new Set<string>();
  const cells = lookupCandidates.map((candidates) => {
    for (const candidate of candidates) {
      const match = candidate in row ? candidate : lowerCaseIndex.get(candidate.toLowerCase());
      if (match !== undefined) {
        matched.add(match);
        return coerceSheetCell(row[match]);
      }
    }
    return "";
  });
  if (matched.size === 0) return null;
  return { cells, unknownKeys: Object.keys(row).filter((key) => !matched.has(key)) };
}

/** One grouped note per table for keyed-row values under keys that name no column. */
function unknownKeysDropped(
  byKey: Map<string, number[]>,
  columns: string[]
): OfficeDroppedItem | null {
  if (byKey.size === 0) return null;
  const firstRow = Math.min(...[...byKey.values()].map((rows) => rows[0]!));
  const keys = [...byKey.entries()].slice(0, 6).map(([key, rows]) => {
    const shown = rows.slice(0, 8).join(", ");
    return `${key} [row${rows.length > 1 ? "s" : ""} ${shown}${rows.length > 8 ? ", …" : ""}]`;
  });
  const more = byKey.size > 6 ? `, +${byKey.size - 6} more key(s)` : "";
  return {
    index: firstRow,
    kind: "row",
    reason: `values under keys that name no column were not written: ${keys.join(", ")}${more} — expected ${describeColumns(columns)}`
  };
}

/** Rich cells (formula, style) always count as content. */
function isBlankCell(cell: OfficeSheetCell): boolean {
  return cell === "" || cell === null;
}

function describeColumns(columns: string[]): string {
  const shown = columns.slice(0, 6).join(", ");
  return `${columns.length}: ${shown}${columns.length > 6 ? ", …" : ""}`;
}

/**
 * A row sent one array too deep (`[["Total", "640"]]`) is the inner cell array:
 * the model marks a totals row by wrapping it. Only a sole element that is an
 * array of scalars unwraps; a cell that is itself a list stays a cell.
 */
export function unwrapRowCells(row: unknown): unknown {
  if (!Array.isArray(row) || row.length !== 1) return row;
  const inner: unknown = row[0];
  const scalar = (cell: unknown) =>
    cell === null || ["string", "number", "boolean"].includes(typeof cell);
  return Array.isArray(inner) && inner.length > 0 && inner.every(scalar) ? inner : row;
}

/**
 * One raw row → its cells, or the reason it carries none. A row never vanishes
 * without a reason: a strict-mode grammar on an item-less row schema lets
 * the model write only `[]`, and every row of a workbook would disappear while
 * the result said "ok".
 */
function normalizeRow(
  row: unknown,
  columns: string[],
  lookupCandidates: string[][]
): NormalizedRow | string {
  row = unwrapRowCells(row);
  if (Array.isArray(row)) {
    return row.length > 0
      ? { cells: row.map(coerceSheetCell), unknownKeys: [] }
      : `row has no cells — expected ${describeColumns(columns)}`;
  }
  const record = coerceObject(row);
  if (!record)
    return `row is not a cell array or {column: value} object — expected ${describeColumns(columns)}`;
  const cells = normalizeRowObject(record, lookupCandidates);
  if (cells) return cells;
  const keys = Object.keys(record).slice(0, 6).join(", ") || "none";
  return `row keys (${keys}) name no column — expected ${describeColumns(columns)}`;
}

export function normalizeBulletText(value: unknown): string | null {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    const text = String(value).trim();
    return text || null;
  }
  const record = coerceObject(value);
  const text =
    typeof record?.text === "string"
      ? record.text
      : typeof record?.title === "string"
        ? record.title
        : typeof record?.body === "string"
          ? record.body
          : "";
  return text.trim() || null;
}

export interface NormalizedOfficeTable {
  columns: string[];
  rows: OfficeSheetCell[][];
  zebra?: boolean;
  theme?: OfficeTableTheme;
  dropped: OfficeDroppedItem[];
}

export function normalizeTable(
  raw: unknown,
  inheritedTheme?: OfficeTableTheme,
  limits: { columns: number; rows: number } = {
    columns: OFFICE_LIMITS.xlsxColumns,
    rows: OFFICE_LIMITS.xlsxRows
  }
): NormalizedOfficeTable | null {
  const table = coerceObject(raw);
  if (!table) return null;
  const dropped: OfficeDroppedItem[] = [];
  const rawColumns = coerceArray(table.columns);
  const columns: string[] = [];
  const lookupCandidates: string[][] = [];
  rawColumns.forEach((entry, index) => {
    if (columns.length >= limits.columns) {
      dropped.push({ index, kind: "column", reason: `column cap ${limits.columns}` });
      return;
    }
    const label = columnLabel(entry);
    if (label === null) {
      dropped.push({ index, kind: "column", reason: "column needs a string or {label}" });
      return;
    }
    columns.push(label);
    lookupCandidates.push(columnLookupCandidates(entry));
  });
  if (columns.length === 0) return null;
  const rows: OfficeSheetCell[][] = [];
  // Blank rows since the last row with content. Interior ones stay — a spacer
  // before a totals row is layout, and formulas address rows by position.
  let trailingBlank: number[] = [];
  const unknownKeyRows = new Map<string, number[]>();
  coerceArray(table.rows).forEach((raw, index) => {
    if (index >= limits.rows) {
      dropped.push({ index, kind: "row", reason: `row cap ${limits.rows}` });
      return;
    }
    const row = normalizeRow(raw, columns, lookupCandidates);
    if (typeof row === "string") {
      dropped.push({ index, kind: "row", reason: row });
      return;
    }
    for (const key of row.unknownKeys)
      unknownKeyRows.set(key, [...(unknownKeyRows.get(key) ?? []), index]);
    rows.push(row.cells);
    trailingBlank = row.cells.every(isBlankCell) ? [...trailingBlank, index] : [];
  });
  const unknownKeys = unknownKeysDropped(unknownKeyRows, columns);
  if (unknownKeys) dropped.push(unknownKeys);
  if (trailingBlank.length > 0) {
    rows.splice(rows.length - trailingBlank.length);
    for (const index of trailingBlank) {
      dropped.push({ index, kind: "row", reason: "blank row after the last row with content" });
    }
  }
  const tableTheme = coerceObject(table.theme) as OfficeTableTheme | null;
  const theme =
    inheritedTheme || tableTheme ? { ...(inheritedTheme ?? {}), ...(tableTheme ?? {}) } : undefined;
  return {
    columns,
    rows,
    ...(typeof table.zebra === "boolean" ? { zebra: table.zebra } : {}),
    ...(theme ? { theme } : {}),
    dropped
  };
}

/** 0-based merge range; row 0 is the header row. */
export interface OfficeMergeRange {
  startRow: number;
  startCol: number;
  endRow: number;
  endCol: number;
}

/** Merge ranges from a raw `mergeCells` argument (objects or JSON string). */
export function normalizeMergeRanges(raw: unknown): OfficeMergeRange[] {
  return coerceArray(raw).flatMap((entry) => {
    const record = coerceObject(entry);
    if (!record) return [];
    const startRow = typeof record.startRow === "number" ? record.startRow : 0;
    const startCol = typeof record.startCol === "number" ? record.startCol : 0;
    const endRow = typeof record.endRow === "number" ? record.endRow : startRow;
    const endCol = typeof record.endCol === "number" ? record.endCol : startCol;
    return [{ startRow, startCol, endRow, endCol }];
  });
}
