/** `edit_document` PowerPoint ops: arguments in, `pptx-ops` calls out. */

import type { OpOutcome } from "./docx-ops.js";
import type { Raw } from "./edit-document-types.js";
import { grid, num, replaceArgs, str, strings, valueMap } from "./edit-op-args.js";
import type { OoxmlPackage } from "./ooxml-package.js";
import {
  pptxDeleteSlides,
  pptxDuplicateSlide,
  pptxFillPlaceholders,
  pptxReplaceText,
  pptxSetNotes,
  pptxSetTable
} from "./pptx-ops.js";

export function applyPptxOp(pkg: OoxmlPackage, name: string, op: Raw): OpOutcome {
  const slide = op.slide !== undefined ? num(op.slide, 1) : undefined;
  switch (name) {
    case "replace_text": {
      const args = replaceArgs(op);
      return "reason" in args
        ? { ok: false, reason: args.reason }
        : pptxReplaceText(pkg, { ...args, ...(slide ? { slide } : {}) });
    }
    case "fill_placeholders":
      return pptxFillPlaceholders(pkg, valueMap(op.values ?? op.data ?? op.fields));
    case "set_table": {
      const columns = strings(op.columns);
      return pptxSetTable(pkg, {
        slide: slide ?? 1,
        table: num(op.table, 1),
        ...(columns.length ? { columns } : {}),
        rows: grid(op.rows)
      });
    }
    case "set_notes":
      return pptxSetNotes(pkg, { slide: slide ?? 1, text: str(op.text ?? op.notes) });
    case "duplicate_slide":
      return pptxDuplicateSlide(pkg, { slide: slide ?? 1 });
    // A deck's pages are its slides: the PDF name means the same delete here.
    case "delete_slide":
    case "delete_pages": {
      const listed = (
        Array.isArray(op.slides) ? op.slides : Array.isArray(op.pages) ? op.pages : []
      )
        .map((n) => num(n, 0))
        .filter((n) => n > 0);
      return pptxDeleteSlides(pkg, { slides: slide ? [slide, ...listed] : listed });
    }
    default:
      return {
        ok: false,
        reason: `"${name}" is not a PowerPoint op — use replace_text, fill_placeholders, set_table, set_notes, duplicate_slide or delete_slide`
      };
  }
}
