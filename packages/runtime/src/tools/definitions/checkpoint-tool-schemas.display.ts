import type { ToolDisplayMap } from "../tool-display-card.js";

export const CHECKPOINT_TOOL_SCHEMAS_DISPLAY: ToolDisplayMap = {
  workspace_revert: {
    kind: "fields",
    facts: [
      { keys: ["restored"], label: "detail.updated", format: "list" },
      { keys: ["deleted"], label: "detail.deleted", format: "list" },
      { keys: ["conflicts"], label: "detail.warnings", format: "list" }
    ]
  }
};
