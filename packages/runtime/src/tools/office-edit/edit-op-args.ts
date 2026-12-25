/** Reading `edit_document` op arguments: aliases, key tables and the tolerant coercions every format shares. */

import { asScalarString } from "../../utils/unknown-record.js";
import { toXmlText } from "../../utils/xml-lite.js";
import { unwrapTextWrapper } from "../../agent/dialect/tool-arg-json.js";
import { unwrapRowCells } from "../office-table-normalize.js";
import type { DocxParagraphInput } from "./docx-ops.js";
import type { EditDocumentFailure, Raw } from "./edit-document-types.js";

const OP_ALIASES: Record<string, string> = {
  replace: "replace_text",
  find_replace: "replace_text",
  fill: "fill_placeholders",
  placeholders: "fill_placeholders",
  set_cell: "set",
  set_cells: "set",
  edit_cells: "set",
  append: "append_rows",
  add_rows: "append_rows",
  add_section: "append_section",
  insert_table: "insert_table_after",
  remove_section: "delete_section",
  comment: "add_comment",
  footnote: "add_footnote",
  insert_footnote: "add_footnote",
  edit_footnote: "set_footnote",
  update_footnote: "set_footnote",
  delete_footnote: "remove_footnote",
  notes: "set_notes",
  duplicate: "duplicate_slide",
  remove_slide: "delete_slide",
  delete_slides: "delete_slide",
  table: "set_table",
  format: "number_format",
  num_fmt: "number_format"
};

export function parseJson(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const t = value.trim();
  if (!(t.startsWith("{") || t.startsWith("["))) return value;
  try {
    return JSON.parse(t) as unknown;
  } catch {
    return value;
  }
}

/** The ops of a call: the readable ones with the position each had in the call, and a failure for every entry that was not one. */
export interface ParsedEditOps {
  ops: Raw[];
  /** Call position of `ops[i]`. */
  indices: number[];
  rejected: EditDocumentFailure[];
}

export function parseEditOps(raw: unknown): ParsedEditOps {
  const value = parseJson(raw);
  const list = Array.isArray(value) ? value : value && typeof value === "object" ? [value] : [];
  const parsed: ParsedEditOps = { ops: [], indices: [], rejected: [] };
  list.forEach((entry, index) => {
    const op = parseJson(entry);
    if (op && typeof op === "object" && !Array.isArray(op)) {
      parsed.ops.push(op as Raw);
      parsed.indices.push(index);
    } else {
      const got = op === null ? "null" : Array.isArray(op) ? "a list" : typeof op;
      parsed.rejected.push({
        index,
        op: "(unreadable)",
        reason: `op ${index + 1} is not an op object (got ${got}) - it was not applied`
      });
    }
  });
  return parsed;
}

export function opName(op: Raw): string {
  const name = asScalarString(op.op ?? op.type ?? op.action)
    .trim()
    .toLowerCase()
    .replace(/[\s-]/g, "_");
  const aliased = OP_ALIASES[name] ?? name;
  return aliased;
}

/** An op argument that cannot be read as what the op needs — the op fails with this reason. */
export class OpArgumentError extends Error {}

/**
 * A text argument. Absent is "", a wrapped scalar (`{text: "..."}`) is its text,
 * and any other object or list fails the op: flattening it to "" would apply
 * the op without the content and report success.
 */
export const str = (v: unknown): string => {
  if (v === undefined || v === null) return "";
  const text = unwrapTextWrapper(v);
  if (text !== undefined) return String(text);
  throw new OpArgumentError(
    `expected plain text but got ${JSON.stringify(v).slice(0, 80)} - send the text itself, e.g. "Next steps"`
  );
};

/**
 * The first of `keys` the op carries (null / undefined count as absent). A
 * missing replacement or cell value is a failed op, never "": `{find,
 * new_string}` would otherwise delete the matched text and report ok.
 */
export function firstPresent(
  op: Raw,
  keys: readonly string[]
): { found: true; value: unknown } | { found: false } {
  for (const key of keys)
    if (op[key] !== undefined && op[key] !== null) return { found: true, value: op[key] };
  return { found: false };
}
export const FIND_KEYS = ["find", "old", "search", "old_string", "old_text", "from"] as const;
export const REPLACE_KEYS = [
  "replace",
  "replacement",
  "new_string",
  "new_text",
  "new",
  "with",
  "to"
] as const;
export const VALUE_KEYS = ["value", "new_value", "val", "text", "to"] as const;

/** replace_text arguments, or the reason they are unusable. */
export function replaceArgs(
  op: Raw
): { find: string; replace: string; all: boolean } | { reason: string } {
  const findArg = firstPresent(op, FIND_KEYS);
  const find = findArg.found ? str(findArg.value) : "";
  if (!find) return { reason: "replace_text needs find (the exact text to change)" };
  const replacement = firstPresent(op, REPLACE_KEYS);
  if (!replacement.found) {
    return {
      reason: `replace_text needs replace (the new text for "${find.slice(0, 60)}"); to delete it on purpose pass replace: ""`
    };
  }
  const replace = str(replacement.value);
  // An identity edit rewrites the file and reports a "change" that changed nothing.
  if (replace === find)
    return {
      reason: `replace_text find and replace are identical ("${find.slice(0, 60)}") — nothing would change; send the new text in replace`
    };
  const all = op.all !== false && op.replace_all !== false;
  return { find, replace, all };
}
export const num = (v: unknown, fallback: number) => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : fallback;
};
export const strings = (v: unknown) => {
  const value = parseJson(v);
  if (Array.isArray(value)) return value.map(str);
  const one = str(value);
  return one ? [one] : [];
};

/**
 * append_section paragraphs: text, or the create_document paragraph shape
 * `{text, footnote?, footnotes?}` (the notes become Word footnotes at its
 * end). Any other key fails the op instead of vanishing.
 */
export function paragraphInputs(v: unknown): DocxParagraphInput[] {
  const value = parseJson(v);
  if (!Array.isArray(value)) return strings(value).map((text) => ({ text, footnotes: [] }));
  return value.map((raw) => {
    const entry = parseJson(raw);
    if (
      !entry ||
      typeof entry !== "object" ||
      Array.isArray(entry) ||
      unwrapTextWrapper(entry) !== undefined
    )
      return { text: str(entry), footnotes: [] };
    const { type, text, footnote, footnotes, ...rest } = entry as Raw;
    const extra = [
      ...Object.keys(rest),
      ...(type !== undefined && type !== "paragraph" ? [`type "${asScalarString(type)}"`] : [])
    ];
    if (extra.length)
      throw new OpArgumentError(
        `a paragraph is "text" or {text, footnote?, footnotes?} — ${extra.join(", ")} cannot be applied there`
      );
    const notes = [...strings(footnote), ...strings(footnotes)].filter((note) => note.trim());
    if (notes.length && !str(text).trim())
      throw new OpArgumentError(
        "a paragraph with a footnote needs its text (the note goes at its end)"
      );
    return { text: str(text), footnotes: notes };
  });
}

export const ANCHOR_KEYS = ["after", "on", "anchor", "find"] as const;
export const NOTE_TEXT_KEYS = ["text", "note", "footnote"] as const;
export const NOTE_ID_KEYS = ["note", "id", "footnote", "ref", "number"] as const;
export const textArg = (op: Raw, keys: readonly string[]) => {
  const arg = firstPresent(op, keys);
  return arg.found ? str(arg.value) : "";
};
export const noteArg = (op: Raw): unknown => {
  const arg = firstPresent(op, NOTE_ID_KEYS);
  return arg.found ? arg.value : undefined;
};

export const grid = (v: unknown): string[][] => {
  const value = parseJson(v);
  return Array.isArray(value)
    ? value.map((raw) => {
        const row = unwrapRowCells(raw);
        return Array.isArray(row) ? row.map(str) : [str(row)];
      })
    : [];
};
export const valueMap = (v: unknown): Record<string, string> => {
  const value = parseJson(v);
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value as Raw).map(([k, x]) => [k.replace(/^\{\{\s*|\s*\}\}$/g, ""), str(x)])
  );
};

/** A Word table named by index and/or the text of the paragraph before it. */
export const tableTarget = (op: Raw) => {
  const table = num(op.table ?? op.table_index, 0);
  return { ...(table ? { table } : {}), after: textArg(op, ["after", "anchor"]) };
};

/** Word `set` cells: one `{row, col, value}` or `cells:[...]`, rows and cols 1-based. */
export function tableCellEdits(op: Raw): Array<{ row: number; col: number; value: string }> {
  const list = parseJson(op.cells);
  const entries = Array.isArray(list) ? list.map(parseJson) : [op];
  return entries.map((entry) => {
    const cell = (entry && typeof entry === "object" ? entry : {}) as Raw;
    const row = num(cell.row, 0);
    const col = num(cell.col ?? cell.column, 0);
    if (!row || !col)
      throw new OpArgumentError("each cell needs row and col (1-based; row 1 is the header)");
    const value = firstPresent(cell, VALUE_KEYS);
    if (!value.found)
      throw new OpArgumentError(`row ${row}, col ${col} needs value (the new cell text)`);
    return { row, col, value: str(value.value) };
  });
}

/**
 * The ops with every string fit for XML, and a note saying what that took: a
 * backslash escape like `\f` or `\b` in the model's JSON arrives as a control
 * character, and the word it stood in front of would be glued without notice.
 */
export function xmlSafeOps(ops: Raw[]): { ops: Raw[]; note?: string } {
  let removed = 0;
  let breaks = 0;
  const safe = (value: unknown): unknown => {
    if (typeof value === "string") {
      const result = toXmlText(value);
      removed += result.removed;
      breaks += result.breaks;
      return result.text;
    }
    if (Array.isArray(value)) return value.map(safe);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, safe(entry)]));
  };
  const cleaned = ops.map((op) => safe(op) as Raw);
  if (!removed && !breaks) return { ops: cleaned };
  const done = [
    ...(removed ? [`${removed} removed`] : []),
    ...(breaks ? [`${breaks} turned into a line break`] : [])
  ].join(", ");
  return {
    ops: cleaned,
    note: `The op text held control characters an Office file cannot store (${done}). If they came from a backslash in JSON, write it doubled and redo that text.`
  };
}
