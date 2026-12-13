import type { ToolDisplayExamples } from "../tool-display-examples.js";

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  workspace_navigate: {
    success: JSON.stringify({
      success: true,
      path: "src/garden.ts",
      errors: 1,
      warnings: 0,
      report: "src/garden.ts:4:3 error: Property 'moisture' does not exist on type 'Bed'."
    }),
    args: { mode: "diagnostics", path: "src/garden.ts" },
    shows: ["facts", "output"],
    outcome: "1 error",
    failure: JSON.stringify({
      success: false,
      error: "workspace_navigate mode=diagnostics requires path"
    })
  }
};
