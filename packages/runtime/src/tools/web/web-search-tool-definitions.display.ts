import type { ToolDisplayMap } from "../definitions/tool-display-card.js";
import { toolDisplay } from "../definitions/tool-display-card.js";

export const WEB_SEARCH_TOOL_DEFINITIONS_DISPLAY: ToolDisplayMap = {
  // `web_search` lists its hits through the owned builder (`display-detail-web.ts`).
  ...toolDisplay({ none: ["deep_research"], owned: ["web_search"] }),
  web_fetch: {
    kind: "fields",
    facts: [
      { keys: ["final_url", "url"], label: "detail.url" },
      { keys: ["title"], label: "detail.title" },
      { keys: ["size", "size_bytes"], label: "detail.size", format: "bytes" },
      {
        keys: ["status_code", "http_status", "status"],
        label: "detail.http_status",
        format: "http"
      }
    ]
  },
  web_scrape: {
    kind: "fields",
    facts: [
      { keys: ["url"], label: "detail.url" },
      { keys: ["count"], label: "detail.count", format: "count" }
    ],
    items: { keys: ["records"], title: ["title", "text"] },
    outcome: [{ keys: ["count"], phrase: "outcome.records" }]
  },
  web_collect: {
    kind: "fields",
    facts: [
      { keys: ["record_count"], label: "detail.count", format: "count" },
      { keys: ["output_path"], label: "detail.path" },
      { keys: ["attention"], label: "detail.note" }
    ],
    items: {
      keys: ["pages"],
      title: ["title", "url"],
      fields: [
        { key: "url", label: "detail.url" },
        { key: "error", label: "detail.reason" }
      ]
    },
    outcome: [
      { keys: ["record_count"], phrase: "outcome.records" },
      { keys: ["pages"], phrase: "outcome.pages", format: "length" }
    ]
  },
  web_monitor: {
    kind: "fields",
    facts: [
      { keys: ["url"], label: "detail.url" },
      { keys: ["title"], label: "detail.title" },
      { keys: ["path"], label: "detail.path" },
      { keys: ["added"], label: "detail.added", format: "list" },
      { keys: ["removed"], label: "detail.removed", format: "list" }
    ]
  },
  download_file: {
    kind: "fields",
    facts: [
      { keys: ["url"], label: "detail.url" },
      { keys: ["path"], label: "detail.path" },
      { keys: ["size_bytes", "size"], label: "detail.size", format: "bytes" },
      { keys: ["http_status", "status_code"], label: "detail.http_status", format: "http" }
    ]
  }
};
