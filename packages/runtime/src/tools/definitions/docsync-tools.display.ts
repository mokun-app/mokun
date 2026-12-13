import type { ToolDisplayMap } from "../tool-display-card.js";

export const DOCSYNC_TOOLS_DISPLAY: ToolDisplayMap = {
  search_docs: {
    kind: "fields",
    facts: [{ keys: ["message"], label: "detail.note" }],
    items: {
      keys: ["results"],
      title: ["section"],
      fields: [
        { key: "tech", label: "detail.name" },
        { key: "url", label: "detail.url" }
      ]
    },
    outcome: [{ keys: ["results"], phrase: "outcome.results", format: "length" }]
  }
};
