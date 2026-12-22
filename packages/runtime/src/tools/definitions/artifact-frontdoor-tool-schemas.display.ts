import type { ToolDisplayMap } from "../tool-display-card.js";

/**
 * The frontdoor's own card covers the actions that report QA (save, patch, validate);
 * a step presents as the handler its action runs, whose card words a listing or a read.
 */
export const ARTIFACT_FRONTDOOR_TOOL_SCHEMAS_DISPLAY: ToolDisplayMap = {
  artifact: {
    kind: "fields",
    facts: [{ keys: ["bytes"], label: "detail.size", format: "bytes" }],
    items: {
      keys: ["quality.checks", "office.findings"],
      title: ["label", "code"],
      fields: [{ key: "message", label: "detail.note" }],
      failedWhen: { key: ["status", "severity"], equals: ["fail", "warn", "error", "warning"] }
    },
    outcome: "checks"
  }
};
