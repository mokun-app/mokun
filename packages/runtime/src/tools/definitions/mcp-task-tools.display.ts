import type { ToolDisplayMap } from "../tool-display-card.js";

export const MCP_TASK_TOOLS_DISPLAY: ToolDisplayMap = {
  // The MCP reading of `deriveStepDetail` (records as a list, the verbatim output behind it).
  call_mcp_tool: { kind: "owned" },
  enable_mcp_server: {
    kind: "fields",
    facts: [
      { keys: ["server"], label: "detail.server" },
      { keys: ["toolCount"], label: "detail.tools", format: "count" }
    ]
  },
  run_mcp_script: {
    kind: "fields",
    facts: [{ keys: ["calls"], label: "detail.calls", format: "count" }],
    items: {
      keys: ["failedCalls"],
      title: ["name"],
      fields: [{ key: "error", label: "detail.reason" }]
    },
    text: ["logs"]
  },
  search_mcp_tools: {
    kind: "fields",
    items: {
      keys: ["matches"],
      title: ["name"],
      fields: [
        { key: "description", label: "detail.summary" },
        { key: "status", label: "detail.status" }
      ]
    },
    outcome: [{ keys: ["matches"], phrase: "outcome.results", format: "length" }]
  }
};
