import type { ToolDisplayMap } from "../tool-display-card.js";

export const PROJECT_KNOWLEDGE_TOOLS_DISPLAY: ToolDisplayMap = {
  search_project_knowledge: {
    kind: "fields",
    items: {
      keys: ["results"],
      title: ["title", "path"],
      fields: [{ key: "path", label: "detail.path" }]
    },
    outcome: [{ keys: ["results"], phrase: "outcome.results", format: "length" }]
  }
};
