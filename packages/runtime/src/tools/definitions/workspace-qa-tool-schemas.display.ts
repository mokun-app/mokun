import {
  toolDisplay,
  type DisplayFactSpec,
  type DisplayItemsSpec,
  type DisplayOutcomeSpec,
  type ToolDisplayCard,
  type ToolDisplayMap
} from "../tool-display-card.js";

/** A scan's findings as a checklist: errors and warnings fail, notes pass. */
const FINDINGS: DisplayItemsSpec = {
  keys: ["findings"],
  title: ["message", "rule"],
  fields: [{ key: "file", label: "detail.path" }],
  failedWhen: { key: "severity", equals: ["error", "warning"] }
};

/** `checks: [{ check, success, output }]` as a pass / fail checklist; a one-line output is the note. */
const CHECKLIST: DisplayItemsSpec = {
  keys: ["checks"],
  title: ["check"],
  fields: [{ key: "output", label: "detail.note" }],
  failedWhen: { key: "success", equals: [false] }
};

const SUMMARY: DisplayFactSpec = { keys: ["summary"], label: "detail.summary" };
const COUNTS: readonly DisplayFactSpec[] = [
  { keys: ["error_count"], label: "detail.errors", format: "count" },
  { keys: ["warning_count"], label: "detail.warnings", format: "count" }
];

const ERROR_WARNING_OUTCOME: readonly DisplayOutcomeSpec[] = [
  { keys: ["error_count"], phrase: "outcome.errors" },
  { keys: ["warning_count"], phrase: "outcome.warnings" }
];
/** A scan whose result states only a summary line besides its findings. */
const SUMMARIZED_SCAN: ToolDisplayCard = {
  kind: "fields",
  facts: [SUMMARY],
  items: FINDINGS,
  outcome: [{ keys: ["findings"], phrase: "outcome.findings", format: "length" }]
};
/** A scan whose result carries error and warning counts. */
const COUNTED_SCAN: ToolDisplayCard = {
  kind: "fields",
  facts: COUNTS,
  items: FINDINGS,
  outcome: ERROR_WARNING_OUTCOME
};

export const WORKSPACE_QA_TOOL_SCHEMAS_DISPLAY: ToolDisplayMap = {
  ...toolDisplay({ owned: ["workspace_browser_verify"] }),
  workspace_consistency_check: SUMMARIZED_SCAN,
  workspace_contract_check: SUMMARIZED_SCAN,
  workspace_perf_scan: SUMMARIZED_SCAN,
  workspace_package_security_check: SUMMARIZED_SCAN,
  workspace_environment_check: SUMMARIZED_SCAN,
  workspace_integration_check: COUNTED_SCAN,
  workspace_asset_integration_check: COUNTED_SCAN,
  workspace_quality_scan: {
    kind: "fields",
    facts: [{ keys: ["scanned_files"], label: "detail.files", format: "count" }, ...COUNTS],
    items: FINDINGS,
    outcome: ERROR_WARNING_OUTCOME
  },
  workspace_web_smoke: {
    kind: "fields",
    facts: [
      SUMMARY,
      { keys: ["html_path"], label: "detail.path" },
      { keys: ["script_count"], label: "detail.files", format: "count" }
    ],
    items: CHECKLIST,
    outcome: "checks"
  },
  workspace_verify_project: {
    kind: "fields",
    facts: [SUMMARY, { keys: ["executed_count"], label: "detail.count", format: "count" }],
    items: CHECKLIST,
    outcome: "checks"
  }
};
