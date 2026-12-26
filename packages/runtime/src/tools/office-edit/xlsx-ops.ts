/**
 * Excel edit ops on the package —
 * surgical SpreadsheetML edits for cell values, formulas and appended rows.
 * Charts, pivots, tables, data validation, VBA and styles stay byte-identical;
 * strings are written inline (`inlineStr`) so the shared-string table is never
 * rewritten; stored formula results are refreshed after every change
 * (`xlsx-formula-cache`).
 */

import { columnIndex, columnLetters } from "../../utils/document-ref.js";
import {
  formulaTextCells,
  looksLikeFormulaText,
  type FormulaTextCell
} from "../office-formula-text.js";
import { formulaReferencesCell } from "../xlsx-formula-eval.js";
import { unescapeXml, type OoxmlPackage } from "./ooxml-package.js";
import type { OpOutcome } from "./docx-ops.js";
import { refreshFormulaResults } from "./xlsx-formula-cache.js";
import { MAX_COLUMN, MAX_ROW } from "./xlsx-formula-shift.js";
import {
  cellXml,
  findCell,
  sheetRows,
  SheetRows,
  tagAttributes,
  type XlsxCellInput
} from "./xlsx-sheet-xml.js";

const WORKBOOK = "xl/workbook.xml";
const CALC_CHAIN = "xl/calcChain.xml";

export interface SheetRef {
  name: string;
  part: string;
}

export function xlsxSheets(pkg: OoxmlPackage): SheetRef[] {
  const workbook = pkg.text(WORKBOOK) ?? "";
  const rels = pkg.text(pkg.relsPath(WORKBOOK)) ?? "";
  const targets = new Map(
    [...rels.matchAll(/<Relationship\b[^>]*>/g)].flatMap((m) => {
      const attributes = tagAttributes(m[0]);
      const id = attributes.get("Id");
      const target = attributes.get("Target");
      return id && target ? [[id, target] as const] : [];
    })
  );
  return [...workbook.matchAll(/<sheet\b[^>]*>/g)].flatMap((m) => {
    const attributes = tagAttributes(m[0]);
    const name = attributes.get("name");
    const relId = [...attributes].find(([key]) => key === "id" || key.endsWith(":id"))?.[1];
    const target = relId ? targets.get(relId) : undefined;
    if (!name || !target) return [];
    const part = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
    return [{ name: unescapeXml(name), part }];
  });
}

export function resolveSheet(pkg: OoxmlPackage, sheet?: string): SheetRef | string {
  const sheets = xlsxSheets(pkg);
  if (!sheet) return sheets[0] ?? "workbook has no sheets";
  return (
    sheets.find((s) => s.name.toLowerCase() === sheet.trim().toLowerCase()) ??
    `sheet "${sheet}" not found (sheets: ${sheets.map((s) => s.name).join(", ")})`
  );
}

function sharedStrings(pkg: OoxmlPackage): string[] {
  const xml = pkg.text("xl/sharedStrings.xml") ?? "";
  return [...xml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
    [...m[1]!.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((t) => unescapeXml(t[1]!)).join("")
  );
}

/** What a cell shows (for before → after lines). */
function cellDisplay(cellXml: string | null, strings: string[]): string {
  if (!cellXml) return "";
  const type = /\bt="([^"]+)"/.exec(cellXml)?.[1];
  const formula = /<f\b[^>]*>([\s\S]*?)<\/f>/.exec(cellXml)?.[1];
  const v = /<v>([\s\S]*?)<\/v>/.exec(cellXml)?.[1];
  if (type === "s" && v !== undefined) return strings[Number(v)] ?? "";
  if (type === "inlineStr")
    return [...cellXml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)]
      .map((t) => unescapeXml(t[1]!))
      .join("");
  if (formula && v === undefined) return `=${unescapeXml(formula)}`;
  return v !== undefined ? unescapeXml(v) : "";
}

function numericLookup(
  rowXmlOf: (row: number) => string | null
): (row: number, col: number) => number | undefined {
  return (row, col) => {
    const rowXml = rowXmlOf(row);
    const cell = rowXml ? findCell(rowXml, `${columnLetters(col)}${row}`) : null;
    if (!cell || /\bt="(?:s|str|inlineStr|b|e)"/.test(cell.xml)) return undefined;
    const v = /<v>([^<]*)<\/v>/.exec(cell.xml)?.[1];
    return v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined;
  };
}

/** Excel rebuilds the calculation chain on open; a stale entry for a cell without a formula triggers its repair prompt. */
function dropCalcChain(pkg: OoxmlPackage): void {
  if (!pkg.has(CALC_CHAIN)) return;
  pkg.remove(CALC_CHAIN);
  const rels = pkg.relsPath(WORKBOOK);
  const relsXml = pkg.text(rels);
  if (relsXml)
    pkg.setText(rels, relsXml.replace(/<Relationship\b[^>]*calcChain\.xml[^>]*\/>/g, ""));
  const types = pkg.text("[Content_Types].xml");
  if (types)
    pkg.setText(
      "[Content_Types].xml",
      types.replace(/<Override\b[^>]*\/xl\/calcChain\.xml[^>]*\/>/g, "")
    );
}

/**
 * Why a cell cannot be overwritten on its own: it anchors a shared or array
 * formula whose other cells would be left without their formula text.
 */
function formulaAnchorBlock(
  cellXml: string,
  ref: string,
  currentSheetXml: () => string
): string | undefined {
  const attributes = tagAttributes(/<f\b([^>]*)>/.exec(cellXml)?.[1] ?? "");
  const range = attributes.get("ref");
  if (!range) return undefined;
  const [from, to] = range.split(":");
  if (attributes.get("t") === "array")
    return to !== undefined && to !== from
      ? `${ref} anchors the array formula ${range}; clear or rewrite the whole range`
      : undefined;
  const si = attributes.get("si");
  if (attributes.get("t") !== "shared" || si === undefined) return undefined;
  const reused = [...currentSheetXml().matchAll(/<f\b([^>]*)>/g)].some((m) => {
    const other = tagAttributes(m[1]!);
    return other.get("t") === "shared" && other.get("si") === si && !other.has("ref");
  });
  return reused
    ? `${ref} anchors a formula shared across ${range}; rewrite the other cells in that range first`
    : undefined;
}

/**
 * Number text after currency signs, percent and spaces are set aside: digits
 * with grouping or decimal marks of any locale ("1.510,00", "2 675,50",
 * "1'030.25"). Plain digits never get here: `cellValue` already made them numbers.
 */
const NUMBER_SHAPED_TEXT = /^[-+\u2212]?\d(?:[\d.,'\u2019]*\d)?$/u;

/** A date written as text (day, month and year joined by dots, dashes or slashes) is a date question, not this one. */
const DATE_SHAPED_TEXT = /^\d{1,4}[./-]\d{1,2}[./-]\d{1,4}$/;

function isNumberShapedText(text: string): boolean {
  const core = text.replace(/[\p{Sc}%\s\u00A0\u202F]/gu, "");
  if (DATE_SHAPED_TEXT.test(core)) return false;
  return core !== text.trim() || /[.,'\u2019]/.test(core) ? NUMBER_SHAPED_TEXT.test(core) : false;
}

/**
 * Edits that would silently compute wrong: a formula that includes its own
 * cell, and number text written where the column holds numbers (SUM skips
 * text, so a total quietly drops it). Both come back with the form that works.
 */
function refusedCellEdit(
  edit: { value?: XlsxCellInput; formula?: string },
  at: { sheet: string; ref: string; row: number; col: number; rows: SheetRows }
): string | undefined {
  if (edit.formula !== undefined && formulaReferencesCell(edit.formula, at.sheet, at.row, at.col)) {
    return `${at.ref}: =${edit.formula.replace(/^=/, "")} includes ${at.ref} itself, a circular reference Excel cannot compute; point it at the other cells only`;
  }
  if (typeof edit.value !== "string" || !isNumberShapedText(edit.value)) return undefined;
  const numberAt = numericLookup((n) => at.rows.rowXml(n));
  const numericColumn =
    numberAt(at.row, at.col) !== undefined ||
    (at.row > 2 && numberAt(at.row - 1, at.col) !== undefined);
  return numericColumn
    ? `${at.ref}: ${JSON.stringify(edit.value)} would be stored as text in a column of numbers, and sums skip text; send the number itself (a JSON number, no currency sign or thousands separator) — the cell keeps its number format`
    : undefined;
}

export function xlsxSetCells(
  pkg: OoxmlPackage,
  sheetName: string | undefined,
  edits: Array<{ ref: string; value?: XlsxCellInput; formula?: string }>
): OpOutcome {
  const sheet = resolveSheet(pkg, sheetName);
  if (typeof sheet === "string") return { ok: false, reason: sheet };
  const sheetXml = pkg.text(sheet.part);
  if (!sheetXml) return { ok: false, reason: `sheet part ${sheet.part} missing` };
  const rows = new SheetRows(sheetXml);
  const strings = sharedStrings(pkg);
  const changed: Array<{ ref: string; line: string; formula?: string }> = [];
  const formulaText: FormulaTextCell[] = [];
  let formulaCleared = false;
  for (const edit of edits) {
    const m = /^\$?([A-Z]{1,3})\$?(\d{1,7})$/i.exec(edit.ref.trim());
    if (!m) return { ok: false, reason: `"${edit.ref}" is not a cell address like C5` };
    const col = columnIndex(m[1]!.toUpperCase());
    const row = Number(m[2]);
    if (row < 1 || row > MAX_ROW || col > MAX_COLUMN)
      return { ok: false, reason: `"${edit.ref}" is outside Excel's grid (A1 to XFD1048576)` };
    if (typeof edit.value === "number" && !Number.isFinite(edit.value))
      return { ok: false, reason: `${edit.ref}: ${edit.value} is not a number Excel can store` };
    const ref = `${m[1]!.toUpperCase()}${row}`;
    const rowXml = rows.rowXml(row);
    const existing = rowXml ? findCell(rowXml, ref) : null;
    const before = cellDisplay(existing?.xml ?? null, strings);
    const style = existing ? (/\bs="(\d+)"/.exec(existing.xml)?.[1] ?? "") : "";
    const blocked = existing
      ? formulaAnchorBlock(existing.xml, ref, () => rows.toString())
      : undefined;
    if (blocked) return { ok: false, reason: blocked };
    const refused = refusedCellEdit(edit, { sheet: sheet.name, ref, row, col, rows });
    if (refused) return { ok: false, reason: refused };
    if (existing && edit.formula === undefined && /<f\b/.test(existing.xml)) formulaCleared = true;
    if (
      edit.formula === undefined &&
      typeof edit.value === "string" &&
      looksLikeFormulaText(edit.value)
    )
      formulaText.push({ ref: `${sheet.name}!${ref}`, text: edit.value });
    rows.upsert(row, col, cellXml(ref, style, edit));
    const label =
      col > 1 && rowXml ? cellDisplay(findCell(rowXml, `A${row}`)?.xml ?? null, strings) : "";
    const after =
      edit.formula !== undefined
        ? `=${edit.formula.replace(/^=/, "")}`
        : JSON.stringify(edit.value ?? null);
    changed.push({
      ref,
      ...(edit.formula !== undefined ? { formula: edit.formula } : {}),
      line: `${sheet.name}!${ref}${label ? ` (${label})` : ""}: ${before ? JSON.stringify(before) : "empty"} → ${after}`
    });
  }
  pkg.setText(sheet.part, rows.toString());
  if (formulaCleared) dropCalcChain(pkg);
  const cells = changed.map(({ ref }) => ({ sheet: sheet.name, ref }));
  const results = refreshFormulaResults(pkg, xlsxSheets(pkg), { cells }).get(sheet.part);
  const lines = changed.map(({ ref, line, formula }) => {
    const result = formula === undefined ? undefined : results?.get(ref);
    return result === undefined ? line : `${line} (= ${result})`;
  });
  return { ok: true, summary: lines.join("; "), formulaText };
}

/**
 * What an appended row inherits: the style of each column and the height of the
 * last body row. A sheet's first row is the header, so a sheet without body
 * rows lends nothing (no header bold or fill on data).
 */
function appendFormat(xml: string): { styles: Map<string, string>; rowAttrs: string } {
  const rows = sheetRows(xml);
  const first = Math.min(...rows.map((row) => row.num));
  const body = rows.filter((row) => row.num > first);
  const source = body.reduce<(typeof body)[number] | undefined>(
    (best, row) => (!best || row.num >= best.num ? row : best),
    undefined
  );
  if (!source) return { styles: new Map(), rowAttrs: "" };
  const openTag = /^<row\b[^>]*>/.exec(source.xml)?.[0] ?? "";
  const height = /\bht="([^"]+)"/.exec(openTag)?.[1];
  const styles = new Map<string, string>();
  for (const m of source.xml.matchAll(/<c\b[^>]*?>/g)) {
    const col = /\br="([A-Z]+)\d+"/.exec(m[0])?.[1];
    const style = /\bs="(\d+)"/.exec(m[0])?.[1];
    if (col && style) styles.set(col, style);
  }
  return { styles, rowAttrs: height ? ` ht="${height}" customHeight="1"` : "" };
}

export function xlsxAppendRows(
  pkg: OoxmlPackage,
  sheetName: string | undefined,
  rows: XlsxCellInput[][]
): OpOutcome {
  const sheet = resolveSheet(pkg, sheetName);
  if (typeof sheet === "string") return { ok: false, reason: sheet };
  const xml = pkg.text(sheet.part);
  if (!xml) return { ok: false, reason: `sheet part ${sheet.part} missing` };
  if (!rows.length) return { ok: false, reason: "append_rows needs rows" };
  const last = Math.max(0, ...sheetRows(xml).map((row) => row.num));
  const width = Math.max(...rows.map((r) => r.length));
  if (last + rows.length > MAX_ROW || width > MAX_COLUMN)
    return {
      ok: false,
      reason: "append_rows would pass Excel's limit of 1,048,576 rows × 16,384 columns"
    };
  const unstorable = rows.flat().find((v) => typeof v === "number" && !Number.isFinite(v));
  if (unstorable !== undefined)
    return { ok: false, reason: `${String(unstorable)} is not a number Excel can store` };
  const format = appendFormat(xml);
  const rowsXml = rows
    .map((cells, i) => {
      const r = last + 1 + i;
      const cellsXml = cells
        .map((value, c) => {
          const col = columnLetters(c + 1);
          return cellXml(`${col}${r}`, format.styles.get(col) ?? "", { value });
        })
        .join("");
      return `<row r="${r}"${format.rowAttrs}>${cellsXml}</row>`;
    })
    .join("");
  let next = /<sheetData\/>/.test(xml)
    ? xml.replace("<sheetData/>", () => `<sheetData>${rowsXml}</sheetData>`)
    : xml.replace("</sheetData>", () => `${rowsXml}</sheetData>`);
  const endRow = last + rows.length;
  next = next.replace(
    /<dimension ref="([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?"\/>/,
    (_m, c1: string, r1: string, c2?: string) => {
      const endCol = columnLetters(Math.max(columnIndex(c2 ?? c1), width));
      return `<dimension ref="${c1}${r1}:${endCol}${endRow}"/>`;
    }
  );
  pkg.setText(sheet.part, next);
  const appended = { sheet: sheet.name, r1: last + 1, r2: endRow, c1: 1, c2: width };
  refreshFormulaResults(pkg, xlsxSheets(pkg), { regions: [appended] });
  return {
    ok: true,
    summary: `${sheet.name}: appended ${rows.length} row(s) at rows ${last + 1}–${endRow}`,
    formulaText: formulaTextCells(sheet.name, rows, last)
  };
}
