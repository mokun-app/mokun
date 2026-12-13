import type { ToolDisplayExamples } from "../tool-display-examples.js";

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  workspace_bootstrap_stack: {
    success: JSON.stringify({
      success: true,
      message: "Scaffolded the Vite stack.",
      stack: "vite-react",
      family: "node",
      action: "bootstrap",
      filesWritten: ["package.json", "index.html", "src/main.tsx"]
    }),
    shows: ["facts", "list"],
    failure: 'Failed: Stack "nope" is not in the catalog.'
  }
};
