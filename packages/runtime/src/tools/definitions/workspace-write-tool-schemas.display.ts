import type { DisplayFactSpec, ToolDisplayMap } from "./tool-display-card.js";

const WRITE_FACTS: readonly DisplayFactSpec[] = [
  { keys: ["warning"], label: "detail.warnings" },
  { keys: ["structure_issues"], label: "detail.findings", format: "list" },
  { keys: ["note"], label: "detail.note" }
];

export const WORKSPACE_WRITE_TOOL_SCHEMAS_DISPLAY: ToolDisplayMap = {
  workspace_create: { kind: "fields", facts: WRITE_FACTS },
  workspace_append: { kind: "fields", facts: WRITE_FACTS },
  workspace_replace: { kind: "fields", facts: WRITE_FACTS },
  workspace_edit_anchored: {
    kind: "fields",
    items: {
      keys: ["results"],
      title: ["path"],
      fields: [{ key: "error", label: "detail.reason" }],
      failedWhen: { key: "success", equals: [false] }
    }
  },
  workspace_delete: {
    kind: "fields",
    facts: [
      { keys: ["deleted"], label: "detail.deleted", format: "list" },
      { keys: ["note"], label: "detail.note" }
    ]
  },
  workspace_move: {
    kind: "fields",
    facts: [
      { keys: ["to"], label: "detail.moved_to" },
      { keys: ["imports"], label: "detail.imports" },
      { keys: ["note"], label: "detail.note" }
    ]
  }
};
