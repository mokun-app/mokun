import type { ToolDisplayMap } from "../tool-display-card.js";

export const NOTEBOOK_TOOL_SCHEMAS_DISPLAY: ToolDisplayMap = {
  notebook_edit: {
    kind: "fields",
    facts: [
      { keys: ["applied"], label: "detail.updated", format: "count" },
      { keys: ["cells"], label: "detail.count", format: "count" }
    ]
  }
};
