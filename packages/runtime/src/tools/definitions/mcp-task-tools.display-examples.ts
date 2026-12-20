import type { ToolDisplayExamples } from "../tool-display-examples.js";

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  call_mcp_tool: {
    success: JSON.stringify({
      events: [
        { id: "ev_01", title: "Seed swap", start: "2026-03-14", location: "Community hall" },
        { id: "ev_02", title: "Bed planning", start: "2026-03-21", location: "Garden shed" }
      ]
    }),
    args: { name: "calendar/list_events", arguments: { month: "2026-03" } },
    shows: ["list", "output"],
    failure: JSON.stringify({
      success: false,
      code: "unavailable",
      error: 'MCP server "calendar" is not reachable.',
      hint: "Try again later."
    })
  },
  enable_mcp_server: {
    success: JSON.stringify({
      success: true,
      server: "pantry",
      toolCount: 4,
      refreshed: true,
      message: "Loaded 4 tool schema(s) from MCP server pantry."
    }),
    args: { server: "pantry" },
    shows: ["facts"],
    failure: JSON.stringify({
      success: false,
      error:
        'MCP server "pantry" is not available to enable: it is switched off or not set up on the Connectors page in the sidebar. Only the user can turn it on there: ask them to, or continue without it.',
      availableServers: ["garden"]
    })
  },
  run_mcp_script: {
    success: JSON.stringify({
      success: true,
      result: { jarsOnShelfTwo: 2, labels: ["Plum jam", "Quince jelly"] },
      calls: 3,
      logs: ["shelf 2 holds 2 jars"]
    }),
    args: {
      code: 'const jars = await mcp.call("pantry/list_jars", {}); return jars.filter((jar) => jar.shelf === 2).length;'
    },
    shows: ["facts", "output"],
    failure: JSON.stringify({
      success: false,
      code: "script_error",
      error: "No MCP tool or connector has this name.",
      calls: 1,
      failedCalls: [{ name: "pantry/list_jar", error: "No MCP tool or connector has this name." }],
      hint: "Fix the program and run it again. Tool names and input schemas come from search_mcp_tools."
    })
  },
  search_mcp_tools: {
    success: JSON.stringify({
      success: true,
      query: "jar inventory",
      matches: [
        {
          name: "pantry/list_jars",
          kind: "tool",
          server: "pantry",
          description: "List the jars on the shelf",
          status: "ready",
          hint: 'Call call_mcp_tool with name "pantry/list_jars".'
        }
      ]
    }),
    args: { query: "jar inventory" },
    shows: ["list"],
    outcome: "1 result"
  }
};
