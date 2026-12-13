import type { ToolDisplayCard, ToolDisplayMap } from "../tool-display-card.js";

/** The static-QA checks of a saved page or board: what did not pass comes first, with its message. */
const QUALITY_CHECKS = {
  keys: ["quality.checks"],
  title: ["label"],
  fields: [{ key: "message", label: "detail.note" }],
  failedWhen: { key: "status", equals: ["fail", "warn"] }
} as const;

const SAVED_PAGE: ToolDisplayCard = {
  kind: "fields",
  facts: [{ keys: ["bytes"], label: "detail.size", format: "bytes" }],
  items: QUALITY_CHECKS,
  outcome: "checks"
};

export const ARTIFACT_CREATE_TOOL_SCHEMAS_DISPLAY: ToolDisplayMap = {
  create_document: {
    kind: "fields",
    facts: [
      { keys: ["format"], label: "detail.format" },
      { keys: ["mutate.total"], label: "detail.count", format: "count" },
      { keys: ["bytes"], label: "detail.size", format: "bytes" }
    ],
    text: ["warning"]
  },
  create_spreadsheet: {
    kind: "fields",
    facts: [
      { keys: ["mutate.total"], label: "detail.sheets", format: "count" },
      { keys: ["_fidelity.total.rows"], label: "detail.rows", format: "count" },
      { keys: ["bytes"], label: "detail.size", format: "bytes" }
    ],
    text: ["warning"]
  },
  create_artifact: SAVED_PAGE,
  create_whiteboard_artifact: SAVED_PAGE
};
