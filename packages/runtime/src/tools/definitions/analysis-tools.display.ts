import type { ToolDisplayMap } from "../tool-display-card.js";

export const ANALYSIS_TOOLS_DISPLAY: ToolDisplayMap = {
  run_analysis: {
    kind: "fields",
    facts: [
      { keys: ["analyzedFile"], label: "detail.path" },
      { keys: ["rowCount"], label: "detail.rows", format: "count" },
      { keys: ["outputFile"], label: "detail.created" },
      { keys: ["bytesWritten"], label: "detail.size", format: "bytes" },
      { keys: ["warning"], label: "detail.note" }
    ],
    items: { keys: ["plots", "files"], title: ["path", "analyzedFile"] }
  }
};
