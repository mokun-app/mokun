import type { ToolDisplayMap } from "../tool-display-card.js";

export const MEMORY_TOOLS_DISPLAY: ToolDisplayMap = {
  extract_memory: {
    kind: "fields",
    facts: [{ keys: ["savedCount"], label: "detail.created", format: "count" }],
    items: { keys: ["results"], title: ["topic"] }
  },
  recall_memories: {
    kind: "fields",
    facts: [
      { keys: ["totalCount"], label: "detail.results", format: "count" },
      { keys: ["message"], label: "detail.note" }
    ],
    items: {
      keys: ["memories"],
      title: ["topic"],
      fields: [
        { key: "category", label: "detail.kind" },
        { key: "content", label: "detail.summary" }
      ]
    },
    outcome: [{ keys: ["totalCount"], phrase: "outcome.results" }]
  }
};
