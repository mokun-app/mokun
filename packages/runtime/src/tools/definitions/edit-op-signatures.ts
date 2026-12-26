/**
 * `edit_document` op signatures — the one table behind the craft doctrine
 * (`get_artifact_craft` family `edit_document`) and the signature a failed op
 * carries back. The wire description names only the common ops.
 */

import type { EditableKind } from "../../contracts/editable-kind.js";

const WORD_OP_SIGNATURES: Record<string, string> = {
  replace_text: '{op:"replace_text", find, replace, track?}',
  fill_placeholders:
    '{op:"fill_placeholders", values:{Customer:"…"}} — fills {{Customer}} or content controls',
  append_section:
    '{op:"append_section", heading?, paragraphs?:["…", {text, footnote?}], bullets?, after?:"<heading text>"} — after: behind the whole section of that heading, styled like it; else at the end',
  insert_table_after: '{op:"insert_table_after", after, columns, rows}',
  append_rows:
    '{op:"append_rows", table:n | after:"<text above the table>", rows} — existing table',
  insert_rows: '{op:"insert_rows", table:n | after:"<text above the table>", at, rows}',
  set: '{op:"set", table:n | after:"<text above the table>", row, col, value} — row 1 = header',
  delete_section: '{op:"delete_section", heading, level?} — with everything under it',
  add_comment: '{op:"add_comment", on, text}',
  add_footnote: '{op:"add_footnote", after, text}',
  set_footnote: '{op:"set_footnote", note:n, text} — n as the read view shows [^n]',
  remove_footnote: '{op:"remove_footnote", note:n}'
};

const EXCEL_OP_SIGNATURES: Record<string, string> = {
  set: '{op:"set", ref:"Costs!C5", value|formula} or {op:"set", sheet, cells:[{ref, value|formula}]}',
  append_rows: '{op:"append_rows", sheet, rows}',
  insert_rows: '{op:"insert_rows", sheet, at:row, count}',
  delete_rows: '{op:"delete_rows", sheet, at:row, count}',
  insert_cols:
    '{op:"insert_cols", sheet, at:"H", count} — new column before H, later cells shift; a SUM that ends at G is not widened',
  delete_cols: '{op:"delete_cols", sheet, at:"H", count}',
  add_sheet: '{op:"add_sheet", name, columns, rows}',
  rename_sheet: '{op:"rename_sheet", sheet, name}',
  copy_style: '{op:"copy_style", from, to}',
  number_format: '{op:"number_format", range, numFmt}'
};

const POWERPOINT_OP_SIGNATURES: Record<string, string> = {
  replace_text: '{op:"replace_text", find, replace, slide?}',
  fill_placeholders: '{op:"fill_placeholders", values:{Customer:"…"}}',
  set_table: '{op:"set_table", slide, table?, rows}',
  set_notes: '{op:"set_notes", slide, text}',
  duplicate_slide: '{op:"duplicate_slide", slide} — 1 = first slide',
  delete_slide: '{op:"delete_slide", slides:[n]} — 1 = first slide'
};

const PDF_OP_SIGNATURES: Record<string, string> = {
  merge: '{op:"merge", inputs:["Appendix.pdf", "Scan.pdf#p=2-3"]}',
  split: '{op:"split", every:N | ranges:["1-3","4-9"]} — new files next to the PDF',
  extract_pages: '{op:"extract_pages", pages:"2-4"} — new file next to the PDF',
  delete_pages: '{op:"delete_pages", pages}',
  reorder: '{op:"reorder", order:[3,1,2]}',
  rotate: '{op:"rotate", pages?, degrees}',
  watermark: '{op:"watermark", text | image}',
  stamp_page_numbers: '{op:"stamp_page_numbers", format?:"{n} / {total}"}',
  set_metadata: '{op:"set_metadata", title?, author?}',
  fill_form: '{op:"fill_form", values:{Field:"…"}} — field names are listed when the PDF is read',
  flatten: '{op:"flatten"}',
  decrypt_with_password: '{op:"decrypt_with_password", password} — only one the user gave',
  redact:
    '{op:"redact", find} | {pages} | {area:{page, x, y, width, height}} — fractions from top-left; burns in, pages become images',
  sign: '{op:"sign", image?, text?, page?, position?} — a visual stamp'
};

export const EDIT_OP_SIGNATURES: Record<EditableKind, Record<string, string>> = {
  docx: WORD_OP_SIGNATURES,
  xlsx: EXCEL_OP_SIGNATURES,
  pptx: POWERPOINT_OP_SIGNATURES,
  pdf: PDF_OP_SIGNATURES
};

const FORMAT_TITLES: Record<EditableKind, string> = {
  docx: "Word (.docx)",
  xlsx: "Excel (.xlsx)",
  pptx: "PowerPoint (.pptx)",
  pdf: "PDF"
};

const EDIT_KINDS = Object.keys(EDIT_OP_SIGNATURES) as EditableKind[];

/** Every op name `edit_document` accepts — the wire enum. */
export const EDIT_DOCUMENT_OP_NAMES: readonly string[] = [
  ...new Set(EDIT_KINDS.flatMap((kind) => Object.keys(EDIT_OP_SIGNATURES[kind])))
];

/** The craft doctrine: every format's op signatures, one line per op. */
export const EDIT_DOCUMENT_CRAFT_DOCTRINE = [
  "# Editing an existing file — op signatures",
  "",
  "## Job",
  "Change an existing Word, Excel, PowerPoint or PDF file in place with `ops` (applied in order); the rest of the file stays untouched. Every change comes back as before → after; an op that cannot apply comes back with its reason and signature.",
  ...EDIT_KINDS.flatMap((kind) => [
    "",
    `## ${FORMAT_TITLES[kind]}`,
    ...Object.values(EDIT_OP_SIGNATURES[kind]).map((signature) => `- ${signature}`)
  ]),
  "",
  "## Anti-patterns",
  "- Keys an op does not take (they are reported as ignored, never applied)",
  "- Rebuilding a whole file to change a few cells or paragraphs",
  "- Reading an op from one format into another: `set` means table cells in Word and cells or ranges in Excel",
  "- Guessing a table, sheet, heading or slide that the read view did not show"
].join("\n");

/**
 * The signature a failed op carries: the op's own line for its format, else the
 * format's whole list (an unknown or misspelled op name).
 */
export function editOpSignatureHint(kind: EditableKind, opName: string): string {
  const signatures = EDIT_OP_SIGNATURES[kind];
  const own = signatures[opName];
  if (own) return `${FORMAT_TITLES[kind]} ${opName}: ${own}`;
  return `${FORMAT_TITLES[kind]} ops: ${Object.values(signatures).join(" · ")}`;
}
