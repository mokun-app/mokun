import type { ToolDisplayExamples } from "../tool-display-examples.js";

const SAVED_PAGE = JSON.stringify({
  success: true,
  path: "artifacts/budget-overview.html",
  writtenPaths: ["artifacts/budget-overview.html"],
  bytes: 18432,
  mode: "created",
  quality: {
    kind: "html-static",
    score: 82,
    summary: "2 of 3 checks passed",
    checks: [
      {
        id: "doctype",
        label: "Document shell",
        status: "pass",
        message: "Include an HTML5 doctype."
      },
      {
        id: "viewport",
        label: "Mobile viewport",
        status: "fail",
        message: "Add a viewport meta tag for mobile rendering."
      },
      { id: "icons", label: "Icon system", status: "pass", message: "Use inline SVG icons." }
    ]
  },
  needsFixes: true,
  valid: false,
  message: "Artifact saved, but static QA still has findings."
});

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  create_document: {
    success: JSON.stringify({
      success: true,
      path: "artifacts/quarterly-report.docx",
      format: "docx",
      bytes: 24576,
      mode: "create",
      status: "partial",
      mutate: { requested: 12, applied: 11, total: 11 },
      warning: "1 item(s) OMITTED from the file: block[7] (unknown block type).",
      message: "Created DOCX (11 block(s)) at artifacts/quarterly-report.docx."
    }),
    shows: ["facts", "output"]
  },
  create_spreadsheet: {
    success: JSON.stringify({
      success: true,
      path: "artifacts/expenses.xlsx",
      format: "xlsx",
      bytes: 9216,
      mode: "create",
      status: "ok",
      mutate: { requested: 2, applied: 2, total: 2 },
      _fidelity: { total: { sheets: 2, rows: 48 } },
      message: "Created XLSX (2 sheet(s), 48 row(s)) at artifacts/expenses.xlsx."
    }),
    shows: ["facts"]
  },
  create_artifact: {
    success: SAVED_PAGE,
    shows: ["facts", "checks"],
    outcome: "2 of 3 passed"
  },
  create_whiteboard_artifact: {
    success: JSON.stringify({
      success: true,
      path: "artifacts/launch-plan.board.html",
      mode: "create",
      bytes: 6144,
      revision: "r3",
      changes: { added: 5 },
      quality: {
        kind: "whiteboard-spec",
        score: 100,
        summary: "All checks passed",
        checks: [
          {
            id: "overlap",
            label: "No overlapping shapes",
            status: "pass",
            message: "Spread shapes apart."
          }
        ]
      },
      message: "Board saved."
    }),
    shows: ["facts", "checks"],
    outcome: "all 1 passed"
  }
};
