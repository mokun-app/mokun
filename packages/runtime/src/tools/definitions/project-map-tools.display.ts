import type { ToolDisplayMap } from "../tool-display-card.js";

export const PROJECT_MAP_TOOLS_DISPLAY: ToolDisplayMap = {
  project_map: {
    kind: "fields",
    facts: [
      { keys: ["summary", "message"], label: "detail.summary" },
      { keys: ["stack"], label: "detail.name" },
      { keys: ["error_count"], label: "detail.errors", format: "count" },
      { keys: ["warning_count"], label: "detail.warnings", format: "count" },
      { keys: ["exists"], label: "detail.files", format: "count" }
    ],
    items: {
      keys: ["issues"],
      title: ["message", "code"],
      fields: [{ key: "paths", label: "detail.path" }],
      failedWhen: { key: "severity", equals: ["error", "warning"] }
    },
    outcome: [
      { keys: ["error_count"], phrase: "outcome.errors" },
      { keys: ["warning_count"], phrase: "outcome.warnings" }
    ]
  }
};
