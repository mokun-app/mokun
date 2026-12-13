/**
 * Word ops on a table that already exists: add rows after or between its rows and set single
 * cells. Rows are cloned from the nearest body row, so borders, shading, widths and the
 * paragraph and run formatting of the table carry over and the header row is never the model.
 * Everything outside the touched rows and cells stays byte-identical.
 */

import {
  paragraphHead,
  scanDocxBody,
  topLevelElements,
  visibleText,
  type DocxBody,
  type XmlSpan
} from "./docx-body-scan.js";
import type { OpOutcome } from "./docx-ops.js";
import { truncate } from "../../utils/text-utils.js";
import { escapeXml, type OoxmlPackage } from "./ooxml-package.js";

const DOCUMENT = "word/document.xml";
/** Tables named in a failure; a longer document is cut with a count. @provenance cap */
const LISTED_TABLES = 12;
/** Characters of a heading, row or cell shown in a failure or summary. @provenance cap */
const PREVIEW_CHARS = 40;

export interface DocxTableTarget {
  /** 1-based, counting the top-level tables of the body. */
  table?: number;
  /** Text of the paragraph the table follows. */
  after: string;
}

interface TableRef {
  index: number;
  span: XmlSpan;
  before: string;
}

const preview = (text: string) => truncate(text, PREVIEW_CHARS, "…");

function cellText(cell: string): string {
  return visibleText(cell).trim();
}

function rowSpans(table: string): XmlSpan[] {
  return topLevelElements(table, ["tr"]);
}

function cellSpans(row: string): XmlSpan[] {
  return topLevelElements(row, ["tc"]);
}

function listTables(body: DocxBody): TableRef[] {
  const tables: TableRef[] = [];
  let before = "";
  for (const block of body.blocks) {
    if (block.name === "tbl") tables.push({ index: tables.length + 1, span: block, before });
    else {
      const text = visibleText(body.xml.slice(block.start, block.end)).trim();
      if (text) before = text;
    }
  }
  return tables;
}

function describeTables(body: DocxBody, tables: TableRef[]): string {
  if (tables.length === 0) return "the document has no table";
  const line = (t: TableRef) => {
    const xml = body.xml.slice(t.span.start, t.span.end);
    const first = rowSpans(xml)[0];
    const header = first
      ? cellSpans(xml.slice(first.start, first.end))
          .map((c) => preview(cellText(xml.slice(first.start + c.start, first.start + c.end))))
          .join(" | ")
      : "";
    return `table ${t.index}${t.before ? ` after "${preview(t.before)}"` : ""} [${header}]`;
  };
  const listed = tables.slice(0, LISTED_TABLES).map(line).join("; ");
  return tables.length > LISTED_TABLES
    ? `${listed}; … ${tables.length - LISTED_TABLES} more`
    : listed;
}

/** The table a `table` index and/or the text of the paragraph before it names; a lone table needs neither. */
function resolveTable(
  body: DocxBody,
  target: DocxTableTarget,
  op: string
): { table: TableRef; tables: TableRef[] } | { reason: string } {
  const tables = listTables(body);
  const available = describeTables(body, tables);
  if (tables.length === 0) return { reason: `${op}: ${available}` };
  let chosen: TableRef | undefined;
  if (target.after) {
    const at = body.blocks.findIndex(
      (block) =>
        block.name === "p" &&
        visibleText(body.xml.slice(block.start, block.end)).includes(target.after)
    );
    if (at < 0)
      return { reason: `${op}: no paragraph contains "${target.after}" — tables: ${available}` };
    chosen = tables.find((t) => t.span.start > body.blocks[at]!.start);
    if (!chosen)
      return { reason: `${op}: no table follows "${target.after}" — tables: ${available}` };
    if (target.table !== undefined && target.table !== chosen.index)
      return {
        reason: `${op}: table ${target.table} is not the table after "${target.after}" (that is table ${chosen.index}) — tables: ${available}`
      };
  } else if (target.table !== undefined) {
    chosen = tables[target.table - 1];
    if (!chosen) return { reason: `${op}: no table ${target.table} — tables: ${available}` };
  } else if (tables.length === 1) {
    chosen = tables[0];
  } else {
    return {
      reason: `${op} needs table (1-based) or after (text of the paragraph before the table) — tables: ${available}`
    };
  }
  return { table: chosen!, tables };
}

const CELL_UNSAFE = /<w:(?:drawing|pict|fldChar|fldSimple|tbl|sdt|object)\b/;

function runsXml(text: string, rPr: string): string {
  const parts = text
    .split("\n")
    .map((line) => `<w:t xml:space="preserve">${escapeXml(line)}</w:t>`);
  return `<w:r>${rPr}${parts.join("<w:br/>")}</w:r>`;
}

/** The cell's open tag and `w:tcPr`, and a paragraph that keeps its first paragraph's and run's formatting. */
function cellWithText(cell: string, text: string, plain: boolean): string {
  const open = /^<w:tc\b[^>]*>/.exec(cell)![0];
  let props = /^<w:tcPr>[\s\S]*?<\/w:tcPr>|^<w:tcPr\/>/.exec(cell.slice(open.length))?.[0] ?? "";
  props = props.replace(/<w:vMerge\b[^>]*\/>/g, "");
  if (plain) props = props.replace(/<w:shd\b[^>]*\/>/g, "");
  const first = topLevelElements(cell, ["p"])[0];
  const paragraph = first ? cell.slice(first.start, first.end) : "";
  const pPr = /<w:pPr>[\s\S]*?<\/w:pPr>/.exec(paragraphHead(paragraph))?.[0] ?? "";
  const rPr =
    /<w:r\b[^>]*>\s*(<w:rPr>[\s\S]*?<\/w:rPr>)/.exec(paragraph.slice(pPr.length))?.[1] ?? "";
  const run = plain
    ? runsXml(text, rPr.replace(/<w:(?:b|bCs|color)\b[^>]*\/>/g, ""))
    : runsXml(text, rPr);
  return `${open}${props}<w:p>${pPr}${run}</w:p></w:tc>`;
}

/** `row` with the cell texts of `values`, formatting taken from `row`'s own cells. */
function cloneRow(row: string, values: string[], plain: boolean): string {
  const cells = cellSpans(row);
  const prefix = row.slice(0, cells[0]!.start).replace(/<w:tblHeader\b[^>]*\/>/g, "");
  const built = cells.map((c, i) =>
    cellWithText(row.slice(c.start, c.end), values[i] ?? "", plain)
  );
  return `${prefix}${built.join("")}</w:tr>`;
}

function templateIndex(rows: number, at: number): number {
  // Row 1 is the header whenever the table has body rows; the nearest body row is the model.
  if (rows === 1) return 0;
  return Math.min(rows - 1, Math.max(1, at - 2));
}

export function docxAddTableRows(
  pkg: OoxmlPackage,
  op: DocxTableTarget & { rows: string[][]; at?: number }
): OpOutcome {
  const name = op.at === undefined ? "append_rows" : "insert_rows";
  const xml = pkg.text(DOCUMENT);
  if (!xml) return { ok: false, reason: "word/document.xml missing" };
  if (op.rows.length === 0)
    return { ok: false, reason: `${name} needs rows (a list of rows, each a list of cell texts)` };
  const body = scanDocxBody(xml, pkg.text("word/styles.xml"));
  const found = resolveTable(body, op, name);
  if ("reason" in found) return { ok: false, reason: found.reason };
  const { table } = found;
  const tableXml = xml.slice(table.span.start, table.span.end);
  const rows = rowSpans(tableXml);
  if (rows.length === 0) return { ok: false, reason: `${name}: table ${table.index} has no rows` };
  const at = op.at ?? rows.length + 1;
  if (at < 1 || at > rows.length + 1)
    return {
      ok: false,
      reason: `${name}: at ${at} is outside table ${table.index}, which has ${rows.length} row(s) — at is 1..${rows.length + 1} (${rows.length + 1} appends)`
    };
  if (op.at !== undefined && rows.length > 1 && at < 2)
    return {
      ok: false,
      reason: `${name}: row 1 of table ${table.index} is the header — use at 2 or later`
    };
  const model = rows[templateIndex(rows.length, at)]!;
  const modelXml = tableXml.slice(model.start, model.end);
  const modelCells = cellSpans(modelXml);
  if (modelCells.length === 0 || CELL_UNSAFE.test(modelXml))
    return {
      ok: false,
      reason: `${name}: the row to copy the layout from holds a picture, field, content control or nested table — nothing added`
    };
  const widest = Math.max(...op.rows.map((r) => r.length));
  if (widest > modelCells.length)
    return {
      ok: false,
      reason: `${name}: a row has ${widest} values but table ${table.index} rows have ${modelCells.length} cells — nothing added`
    };
  const plain = rows.length === 1;
  const added = op.rows.map((values) => cloneRow(modelXml, values, plain)).join("");
  const insertAt =
    table.span.start + (at > rows.length ? rows[rows.length - 1]!.end : rows[at - 1]!.start);
  pkg.setText(DOCUMENT, xml.slice(0, insertAt) + added + xml.slice(insertAt));
  const first = op.rows[0]!.map((v) => preview(v)).join(" | ");
  return {
    ok: true,
    summary: `table ${table.index}${table.before ? ` (after "${preview(table.before)}")` : ""}: added ${op.rows.length} row(s) as row ${at}${op.rows.length > 1 ? `-${at + op.rows.length - 1}` : ""} (${rows.length} → ${rows.length + op.rows.length} rows), formatted like row ${rows.indexOf(model) + 1}: ${first}`
  };
}

export interface DocxCellEdit {
  row: number;
  col: number;
  value: string;
}

export function docxSetTableCells(
  pkg: OoxmlPackage,
  op: DocxTableTarget & { cells: DocxCellEdit[] }
): OpOutcome {
  const xml = pkg.text(DOCUMENT);
  if (!xml) return { ok: false, reason: "word/document.xml missing" };
  if (op.cells.length === 0)
    return { ok: false, reason: "set needs row, col and value (or cells:[{row, col, value}])" };
  const body = scanDocxBody(xml, pkg.text("word/styles.xml"));
  const found = resolveTable(body, op, "set");
  if ("reason" in found) return { ok: false, reason: found.reason };
  const { table } = found;
  const tableXml = xml.slice(table.span.start, table.span.end);
  const rows = rowSpans(tableXml);
  const edits: Array<{ span: XmlSpan; xml: string; log: string }> = [];
  const seen = new Set<string>();
  for (const cell of op.cells) {
    const row = rows[cell.row - 1];
    if (!row)
      return {
        ok: false,
        reason: `set: table ${table.index} has ${rows.length} row(s), no row ${cell.row} — nothing changed`
      };
    const rowXml = tableXml.slice(row.start, row.end);
    const cells = cellSpans(rowXml);
    const span = cells[cell.col - 1];
    if (!span)
      return {
        ok: false,
        reason: `set: row ${cell.row} of table ${table.index} has ${cells.length} cell(s), no col ${cell.col} — nothing changed`
      };
    const key = `${cell.row}:${cell.col}`;
    if (seen.has(key))
      return {
        ok: false,
        reason: `set: row ${cell.row}, col ${cell.col} is listed twice — nothing changed`
      };
    seen.add(key);
    const cellXml = rowXml.slice(span.start, span.end);
    if (CELL_UNSAFE.test(cellXml))
      return {
        ok: false,
        reason: `set: row ${cell.row}, col ${cell.col} holds a picture, field, content control or nested table that a text value would remove — nothing changed`
      };
    edits.push({
      span: { name: "tc", start: row.start + span.start, end: row.start + span.end },
      xml: cellWithText(cellXml, cell.value, false),
      log: `r${cell.row}c${cell.col} "${preview(cellText(cellXml))}" → "${preview(cell.value)}"`
    });
  }
  let next = tableXml;
  for (const edit of [...edits].sort((a, b) => b.span.start - a.span.start))
    next = next.slice(0, edit.span.start) + edit.xml + next.slice(edit.span.end);
  pkg.setText(DOCUMENT, xml.slice(0, table.span.start) + next + xml.slice(table.span.end));
  return {
    ok: true,
    summary: `table ${table.index}${table.before ? ` (after "${preview(table.before)}")` : ""}: set ${edits.map((e) => e.log).join("; ")}`
  };
}
