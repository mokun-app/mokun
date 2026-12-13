import type { ToolDisplayMap } from "../tool-display-card.js";

export const WORKPLAN_TOOLS_DISPLAY: ToolDisplayMap = {
  workplan: {
    kind: "fields",
    facts: [
      { keys: ["steps.progress"], label: "detail.status" },
      { keys: ["message", "slices.summary"], label: "detail.summary" }
    ]
  }
};
