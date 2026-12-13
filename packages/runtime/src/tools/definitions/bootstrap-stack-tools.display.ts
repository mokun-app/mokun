import type { ToolDisplayMap } from "../tool-display-card.js";

export const BOOTSTRAP_STACK_TOOLS_DISPLAY: ToolDisplayMap = {
  workspace_bootstrap_stack: {
    kind: "fields",
    plainNote: true,
    facts: [
      { keys: ["stack"], label: "detail.name" },
      { keys: ["message"], label: "detail.summary" },
      { keys: ["notWrittenReason"], label: "detail.reason" }
    ],
    items: { keys: ["filesWritten", "filesNotWritten"], title: ["path"] }
  }
};
