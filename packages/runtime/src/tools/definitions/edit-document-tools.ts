import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { toolIcons } from "./tool-icons.js";
/**
 * `edit_document` — one edit contract for existing Word / Excel / PowerPoint
 * files and PDFs.
 * Ops are applied surgically by the host; see `tools/office-edit/edit-document.ts`.
 */
export const EDIT_DOCUMENT_TOOLS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "edit_document",
      description:
        "Edit an EXISTING .docx / .xlsx / .pptx / .pdf in place with ops; the rest of the file stays untouched. Works on the user's own files in the working folder and on uploads. " +
        'Word: {op:"replace_text", find, replace, track?} · fill_placeholders {values:{Customer:"…"}} ({{Customer}} or content controls) · append_section {heading?, paragraphs?:["…", {text, footnote?}], bullets?, after?:"<heading text>"} (after: behind the whole section of that heading, styled like it; else at the end) · insert_table_after {after, columns, rows} · existing table (table:n | after:"<text above it>"): append_rows {rows} · insert_rows {at, rows} · set {row, col, value} (row 1 = header) · delete_section {heading, level?} (with everything under it) · add_comment {on, text} · add_footnote {after, text} · set_footnote {note:n, text} / remove_footnote {note:n} (n as the read view shows [^n]). ' +
        'Excel: set {ref:"Costs!C5", value|formula} or {sheet, cells:[{ref, value|formula}]} · append_rows {sheet, rows} · insert_rows/delete_rows {sheet, at:row, count} · insert_cols/delete_cols {sheet, at:"H", count} (new column before H, later cells shift; a SUM that ends at G is not widened) · add_sheet {name, columns, rows} · rename_sheet {sheet, name} · copy_style {from, to} · number_format {range, numFmt}. ' +
        "PowerPoint: replace_text {find, replace, slide?} · fill_placeholders · set_table {slide, table?, rows} · set_notes {slide, text} · duplicate_slide {slide} · delete_slide {slides:[n]} (1 = first slide). " +
        'PDF: merge {inputs:["Appendix.pdf", "Scan.pdf#p=2-3"]} · split {every:N | ranges:["1-3","4-9"]} / extract_pages {pages:"2-4"} (new files next to it) · delete_pages {pages} · reorder {order:[3,1,2]} · rotate {pages?, degrees} · watermark {text | image} · stamp_page_numbers {format?:"{n} / {total}"} · set_metadata {title?, author?} · fill_form {values:{Field:"…"}} (names are listed when the PDF is read) · flatten · decrypt_with_password {password} (only one the user gave) · redact {find} | {pages} | {area:{page, x, y, width, height}} (fractions from top-left; burns in, pages become images) · sign {image?, text?, page?, position?} (a visual stamp). ' +
        "Every change comes back as before → after; ops that cannot apply come back with the reason. New files: the create tools.",
      parameters: {
        type: "object" as const,
        properties: {
          path: {
            type: "string",
            description: "The file to edit (relative paths resolve in the working folder)."
          },
          ops: {
            type: "array",
            maxItems: 100,
            description: "Edit operations, applied in order.",
            items: {
              type: "object",
              additionalProperties: true,
              properties: {
                op: {
                  type: "string",
                  enum: [
                    "replace_text",
                    "fill_placeholders",
                    "append_section",
                    "insert_table_after",
                    "delete_section",
                    "add_comment",
                    "add_footnote",
                    "set_footnote",
                    "remove_footnote",
                    "set",
                    "append_rows",
                    "insert_rows",
                    "delete_rows",
                    "insert_cols",
                    "delete_cols",
                    "add_sheet",
                    "rename_sheet",
                    "copy_style",
                    "number_format",
                    "set_table",
                    "set_notes",
                    "duplicate_slide",
                    "delete_slide",
                    "merge",
                    "split",
                    "extract_pages",
                    "delete_pages",
                    "reorder",
                    "rotate",
                    "watermark",
                    "stamp_page_numbers",
                    "set_metadata",
                    "fill_form",
                    "flatten",
                    "decrypt_with_password",
                    "redact",
                    "sign"
                  ]
                }
              },
              required: ["op"]
            }
          }
        },
        required: ["path", "ops"]
      }
    }
  }
];

export const EDIT_DOCUMENT_TOOLS_ICONS = toolIcons({
  document: ["edit_document"]
});
