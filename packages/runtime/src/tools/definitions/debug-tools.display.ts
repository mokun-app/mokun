import type { ToolDisplayMap } from "./tool-display-card.js";

// Every action answers with the same keys; a value or a place is there when the program has stopped.
export const DEBUG_TOOLS_DISPLAY: ToolDisplayMap = {
  debug_program: {
    kind: "fields",
    facts: [
      { keys: ["at"], label: "detail.stopped_at" },
      { keys: ["reason"], label: "detail.reason" },
      { keys: ["value"], label: "detail.value" },
      { keys: ["exitCode"], label: "detail.exit_code" },
      { keys: ["breakpoints"], label: "detail.breakpoints", format: "list" }
    ],
    text: ["output"]
  }
};
