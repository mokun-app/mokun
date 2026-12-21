import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { EDIT_DOCUMENT_OP_NAMES } from "../office-edit/edit-op-signatures.js";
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
        "Edit an EXISTING .docx / .xlsx / .pptx / .pdf in place with ops; the rest of the file stays untouched. Works on the user's own files in the working folder and on uploads. New files: the create tools. " +
        'Common ops — Word: replace_text {find, replace, track?} · fill_placeholders {values:{Customer:"…"}} ({{Customer}} or content controls) · append_section {heading?, paragraphs?, bullets?, after?:"<heading text>"} · table cells (table:n | after:"<text above it>"): set {row, col, value} (row 1 = header) / append_rows {rows}. ' +
        'Excel: set {ref:"Costs!C5", value|formula} · append_rows {sheet, rows}. PowerPoint: replace_text {find, replace, slide?} · delete_slide {slides:[n]} (1 = first slide). PDF: merge {inputs:["Appendix.pdf", "Scan.pdf#p=2-3"]} · split {every:N | ranges:["1-3","4-9"]}. ' +
        "The op enum lists every other op (comments, footnotes, rows/columns, sheets, notes, page ops, redact, sign, …); an op that cannot apply comes back with its reason and exact signature. Every change comes back as before → after.",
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
                  enum: [...EDIT_DOCUMENT_OP_NAMES]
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
