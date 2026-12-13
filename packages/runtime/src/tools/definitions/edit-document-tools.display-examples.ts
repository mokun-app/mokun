import type { ToolDisplayExamples } from "../tool-display-examples.js";

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  edit_document: {
    success: JSON.stringify({
      success: true,
      status: "ok",
      path: "reports/summary.docx",
      kind: "docx",
      changes: ["Heading 2: Overview → Summary", "Paragraph 4: 2023 → 2024"],
      writtenPaths: ["reports/summary.docx"],
      message: "Edited reports/summary.docx: 2 change(s)."
    }),
    shows: ["output"],
    failure: JSON.stringify({
      success: false,
      status: "no-change",
      unchanged: true,
      path: "reports/summary.docx",
      kind: "docx",
      changes: [],
      failed: [{ index: 0, op: "replace_text", reason: "The text to replace was not found." }],
      message: "Nothing was changed in reports/summary.docx."
    })
  }
};
