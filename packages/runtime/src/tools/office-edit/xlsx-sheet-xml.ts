/**
 * SpreadsheetML of one worksheet: finding rows and cells, writing one cell and
 * upserting it in row and column order.
 */

import { columnIndex, columnLetters } from "../../utils/document-ref.js";
import { escapeXml } from "./ooxml-package.js";

const ROW_RE = /<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g;
export type XlsxCellInput = string | number | boolean | null;

/** Attributes of one start tag, whatever their order (`r:id` keeps its prefix). */
export function tagAttributes(tag: string): Map<string, string> {
  return new Map([...tag.matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)].map((m) => [m[1]!, m[2]!]));
}

interface CellHit {
  start: number;
  end: number;
  xml: string;
}

/** Every `<row>` of a sheet with its number; a row without `r` is the one after the previous row. */
export function sheetRows(sheetXml: string): Array<{ index: number; xml: string; num: number }> {
  let previous = 0;
  return [...sheetXml.matchAll(ROW_RE)].map((m) => {
    const openTag = /^<row\b[^>]*>/.exec(m[0])?.[0] ?? "";
    previous = Number(/\br="(\d+)"/.exec(openTag)?.[1] ?? previous + 1);
    return { index: m.index, xml: m[0], num: previous };
  });
}

export function findRow(sheetXml: string, row: number): CellHit | null {
  const m = sheetRows(sheetXml).find((candidate) => candidate.num === row);
  return m ? { start: m.index, end: m.index + m.xml.length, xml: m.xml } : null;
}

export function findCell(rowXml: string, ref: string): CellHit | null {
  const m = new RegExp(`<c\\b[^>]*\\br="${ref}"[^>]*?(?:/>|>[\\s\\S]*?</c>)`).exec(rowXml);
  return m ? { start: m.index, end: m.index + m[0].length, xml: m[0] } : null;
}

export function cellXml(
  ref: string,
  style: string,
  input: { value?: XlsxCellInput; formula?: string }
): string {
  const s = style ? ` s="${style}"` : "";
  if (input.formula !== undefined) {
    return `<c r="${ref}"${s}><f>${escapeXml(input.formula.replace(/^=/, ""))}</f></c>`;
  }
  const value = input.value ?? null;
  if (value === null || value === "") return `<c r="${ref}"${s}/>`;
  if (typeof value === "number") return `<c r="${ref}"${s}><v>${value}</v></c>`;
  if (typeof value === "boolean") return `<c r="${ref}"${s} t="b"><v>${value ? 1 : 0}</v></c>`;
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
}

/** Put `cell` into one row's XML keeping column order. */
function upsertIntoRow(rowXmlIn: string, ref: string, col: number, cell: string): string {
  let rowXml = rowXmlIn.endsWith("/>") ? rowXmlIn.replace(/\/>$/, `></row>`) : rowXmlIn;
  const existing = findCell(rowXml, ref);
  if (existing) {
    rowXml = rowXml.slice(0, existing.start) + cell + rowXml.slice(existing.end);
  } else {
    const cells = [...rowXml.matchAll(/<c\b[^>]*\br="([A-Z]+)\d+"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g)];
    const next = cells.find((m) => columnIndex(m[1]!) > col);
    const at = next ? next.index : rowXml.lastIndexOf("</row>");
    rowXml = rowXml.slice(0, at) + cell + rowXml.slice(at);
  }
  return rowXml;
}

/** Insert `cell` into its row keeping column order (creating the row in order when needed). */
export function upsertCell(sheetXml: string, row: number, col: number, cell: string): string {
  const ref = `${columnLetters(col)}${row}`;
  const rowHit = findRow(sheetXml, row);
  if (!rowHit) {
    const after = sheetRows(sheetXml)
      .filter((m) => m.num < row)
      .pop();
    const newRow = `<row r="${row}">${cell}</row>`;
    if (after) {
      const at = after.index + after.xml.length;
      return sheetXml.slice(0, at) + newRow + sheetXml.slice(at);
    }
    return /<sheetData\/>/.test(sheetXml)
      ? sheetXml.replace("<sheetData/>", () => `<sheetData>${newRow}</sheetData>`)
      : sheetXml.replace(/<sheetData>/, () => `<sheetData>${newRow}`);
  }
  const rowXml = upsertIntoRow(rowHit.xml, ref, col, cell);
  return sheetXml.slice(0, rowHit.start) + rowXml + sheetXml.slice(rowHit.end);
}

/**
 * A sheet split once into rows and the text between them, so a batch of edits
 * touches one row's string instead of re-scanning and rebuilding the whole
 * sheet per cell. `toString()` reproduces the sheet byte for byte.
 */
export class SheetRows {
  private gaps: string[] = [];
  private rows: Array<{ num: number; xml: string }> = [];
  private firstByNum = new Map<number, number>();

  constructor(sheetXml: string) {
    this.load(sheetXml);
  }

  private load(sheetXml: string): void {
    this.gaps = [];
    this.rows = [];
    let cursor = 0;
    for (const row of sheetRows(sheetXml)) {
      this.gaps.push(sheetXml.slice(cursor, row.index));
      this.rows.push({ num: row.num, xml: row.xml });
      cursor = row.index + row.xml.length;
    }
    this.gaps.push(sheetXml.slice(cursor));
    this.reindex();
  }

  private reindex(): void {
    this.firstByNum.clear();
    this.rows.forEach((row, index) => {
      if (!this.firstByNum.has(row.num)) this.firstByNum.set(row.num, index);
    });
  }

  rowXml(num: number): string | null {
    const index = this.firstByNum.get(num);
    return index === undefined ? null : this.rows[index]!.xml;
  }

  upsert(row: number, col: number, cell: string): void {
    const index = this.firstByNum.get(row);
    if (index !== undefined) {
      const target = this.rows[index]!;
      target.xml = upsertIntoRow(target.xml, `${columnLetters(col)}${row}`, col, cell);
      return;
    }
    let after = -1;
    this.rows.forEach((candidate, i) => {
      if (candidate.num < row) after = i;
    });
    if (after < 0) {
      // No row before it: the sheet-data edge cases live in `upsertCell`.
      this.load(upsertCell(this.toString(), row, col, cell));
      return;
    }
    this.rows.splice(after + 1, 0, { num: row, xml: `<row r="${row}">${cell}</row>` });
    this.gaps.splice(after + 1, 0, "");
    this.reindex();
  }

  toString(): string {
    let out = this.gaps[0]!;
    this.rows.forEach((row, i) => {
      out += row.xml + this.gaps[i + 1]!;
    });
    return out;
  }
}
