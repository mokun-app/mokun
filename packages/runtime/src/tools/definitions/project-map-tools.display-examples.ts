import type { ToolDisplayExamples } from "../tool-display-examples.js";

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  project_map: {
    success: JSON.stringify({
      ok: true,
      error_count: 0,
      warning_count: 1,
      issues: [
        {
          code: "duplicate-route",
          severity: "warning",
          message: "Two files define the /about page.",
          paths: ["app/about/page.tsx", "app/(site)/about/page.tsx"]
        }
      ],
      summary: "1 consistency warning(s) — review before continuing."
    }),
    args: { action: "check" },
    shows: ["facts", "checks"],
    outcome: "1 warning",
    failure: JSON.stringify({ ok: false, error: "No project map yet." })
  }
};
