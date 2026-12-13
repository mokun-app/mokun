/** `edit_document` Word ops: arguments in, `docx-ops` / `docx-footnote-ops` calls out. */

import {
  docxAddComment,
  docxAppendSection,
  docxFillPlaceholders,
  docxInsertTableAfter,
  docxReplaceText,
  type OpOutcome
} from "./docx-ops.js";
import { docxDeleteSection } from "./docx-section-ops.js";
import { docxAddTableRows, docxSetTableCells } from "./docx-table-ops.js";
import { docxAddFootnote, docxRemoveFootnote, docxSetFootnote } from "./docx-footnote-ops.js";
import type { Raw } from "./edit-document-types.js";
import {
  ANCHOR_KEYS,
  NOTE_TEXT_KEYS,
  grid,
  noteArg,
  num,
  paragraphInputs,
  replaceArgs,
  str,
  strings,
  tableCellEdits,
  tableTarget,
  textArg,
  valueMap
} from "./edit-op-args.js";
import type { OoxmlPackage } from "./ooxml-package.js";

export function applyDocxOp(pkg: OoxmlPackage, name: string, op: Raw, author: string): OpOutcome {
  switch (name) {
    case "replace_text": {
      const args = replaceArgs(op);
      return "reason" in args
        ? { ok: false, reason: args.reason }
        : docxReplaceText(pkg, { ...args, track: op.track === true, author });
    }
    case "fill_placeholders":
      return docxFillPlaceholders(pkg, valueMap(op.values ?? op.data ?? op.fields));
    case "append_section":
      return docxAppendSection(pkg, {
        ...(str(op.heading ?? op.title) ? { heading: str(op.heading ?? op.title) } : {}),
        ...(op.level !== undefined ? { level: num(op.level, 1) } : {}),
        ...(str(op.after) ? { after: str(op.after) } : {}),
        paragraphs: paragraphInputs(op.paragraphs ?? op.text ?? op.paragraph),
        bullets: strings(op.bullets ?? op.items)
      });
    case "insert_table_after":
      return docxInsertTableAfter(pkg, {
        after: str(op.after ?? op.anchor),
        columns: strings(op.columns),
        rows: grid(op.rows)
      });
    case "append_rows":
      return docxAddTableRows(pkg, { ...tableTarget(op), rows: grid(op.rows) });
    case "insert_rows": {
      const at = num(op.at ?? op.row ?? op.index, 0);
      return at
        ? docxAddTableRows(pkg, { ...tableTarget(op), rows: grid(op.rows), at })
        : {
            ok: false,
            reason: "insert_rows needs at (the row number the new rows take, 1 = header)"
          };
    }
    case "set":
      return docxSetTableCells(pkg, { ...tableTarget(op), cells: tableCellEdits(op) });
    case "delete_section":
      return docxDeleteSection(pkg, {
        heading: textArg(op, ["heading", "section", "title"]),
        ...(num(op.level, 0) ? { level: num(op.level, 0) } : {}),
        ...(num(op.occurrence, 0) ? { occurrence: num(op.occurrence, 0) } : {})
      });
    case "add_comment":
      return docxAddComment(pkg, {
        on: str(op.on ?? op.anchor ?? op.find),
        text: str(op.text ?? op.comment),
        author: str(op.author) || author
      });
    case "add_footnote":
      return docxAddFootnote(pkg, {
        after: textArg(op, ANCHOR_KEYS),
        text: textArg(op, NOTE_TEXT_KEYS)
      });
    case "set_footnote":
      return docxSetFootnote(pkg, {
        note: noteArg(op),
        text: textArg(op, ["text", "new_text", "replace", "to"])
      });
    case "remove_footnote":
      return docxRemoveFootnote(pkg, { note: noteArg(op) });
    default:
      return {
        ok: false,
        reason: `"${name}" is not a Word op — use replace_text, fill_placeholders, append_section, insert_table_after, append_rows, insert_rows, set (table cells), delete_section, add_comment, add_footnote, set_footnote or remove_footnote`
      };
  }
}
