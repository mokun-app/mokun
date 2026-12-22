import type { ToolDisplayExamples } from "../tool-display-examples.js";

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  artifact: {
    success: JSON.stringify({
      success: true,
      path: "artifacts/trip-plan.html",
      writtenPaths: ["artifacts/trip-plan.html"],
      bytes: 12288,
      mode: "patched",
      applied: [{ index: 1, count: 1 }],
      quality: {
        kind: "html-static",
        score: 74,
        summary: "1 of 2 checks passed",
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
          }
        ]
      },
      message: "Patch applied."
    }),
    args: {
      action: "patch",
      path: "artifacts/trip-plan.html",
      replacements: [{ old_string: "Trip plan", new_string: "Trip plan 2027" }]
    },
    shows: ["facts", "checks"],
    outcome: "1 of 2 passed"
  }
};
