import type { ToolDisplayExamples } from "../tool-display-examples.js";

const QUALITY = {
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
};

const SAVED = JSON.stringify({
  success: true,
  path: "artifacts/trip-plan.html",
  writtenPaths: ["artifacts/trip-plan.html"],
  bytes: 12288,
  mode: "updated",
  quality: QUALITY,
  needsFixes: true,
  valid: false,
  message: "Artifact saved, but static QA still has findings."
});

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  validate_artifact: {
    success: JSON.stringify({
      success: true,
      valid: false,
      needsFixes: true,
      path: "artifacts/trip-plan.html",
      type: "html",
      quality: QUALITY,
      message: "Static artifact QA complete."
    }),
    shows: ["checks"],
    outcome: "1 of 2 passed"
  },
  update_artifact: {
    success: SAVED,
    shows: ["facts", "checks"],
    outcome: "1 of 2 passed"
  },
  patch_artifact: {
    success: JSON.stringify({
      ...(JSON.parse(SAVED) as Record<string, unknown>),
      mode: "patched",
      applied: [{ index: 1, count: 1 }],
      message: "Patch applied."
    }),
    shows: ["facts", "checks"],
    outcome: "1 of 2 passed"
  }
};
