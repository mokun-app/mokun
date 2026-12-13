import type { ToolDisplayMap } from "../tool-display-card.js";

export const NAVIGATE_TOOL_SCHEMAS_DISPLAY: ToolDisplayMap = {
  workspace_navigate: {
    kind: "fields",
    facts: [
      { keys: ["reference_count", "match_count"], label: "detail.count", format: "count" },
      { keys: ["errors"], label: "detail.errors", format: "count" },
      { keys: ["warnings"], label: "detail.warnings", format: "count" },
      { keys: ["location"], label: "detail.target" }
    ],
    items: {
      keys: ["references", "results"],
      title: ["title", "path"],
      fields: [{ key: "line", label: "detail.lines" }]
    },
    text: ["matches", "report", "type"],
    outcome: [
      { keys: ["reference_count", "match_count"], phrase: "outcome.matches" },
      { keys: ["errors"], phrase: "outcome.errors" },
      { keys: ["warnings"], phrase: "outcome.warnings" }
    ]
  }
};
