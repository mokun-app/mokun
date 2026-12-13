import type { ToolDisplayExamples } from "../tool-display-examples.js";

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  browser: {
    success: JSON.stringify({
      success: true,
      action: "read_text",
      url: "https://garden.example/beds",
      title: "Raised beds",
      text: "Raised beds drain well and warm early.",
      truncated: false
    }),
    args: { action: "read_text" },
    shows: ["output"]
  }
};
