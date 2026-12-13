import type { ToolDisplayCard, ToolDisplayMap } from "../tool-display-card.js";

/**
 * The QA checks of a page (`quality.checks`, `status`) or an Office file (`office.findings`,
 * `severity`): what did not pass comes first, with its message.
 */
const QUALITY_CHECKS = {
  keys: ["quality.checks", "office.findings"],
  title: ["label", "code"],
  fields: [{ key: "message", label: "detail.note" }],
  failedWhen: { key: ["status", "severity"], equals: ["fail", "warn", "error", "warning"] }
} as const;

const SAVED_PAGE: ToolDisplayCard = {
  kind: "fields",
  facts: [{ keys: ["bytes"], label: "detail.size", format: "bytes" }],
  items: QUALITY_CHECKS,
  outcome: "checks"
};

export const ARTIFACT_MANAGE_TOOL_SCHEMAS_DISPLAY: ToolDisplayMap = {
  validate_artifact: { kind: "fields", items: QUALITY_CHECKS, outcome: "checks" },
  update_artifact: SAVED_PAGE,
  patch_artifact: SAVED_PAGE
};
