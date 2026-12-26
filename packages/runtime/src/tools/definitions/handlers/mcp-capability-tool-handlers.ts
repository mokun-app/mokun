/**
 * `search_mcp_tools` / `call_mcp_tool` / `run_mcp_script` dispatch. The host (AgentController,
 * `agent/composer/mcp-capability-tools.ts`) owns the live MCP state; this module only
 * routes the call.
 *
 * `call_mcp_tool` reaches this handler only when the orchestrator did NOT
 * admit it as an inner `mcp_*` call (`capability-call-admission.ts`): the
 * host answers with the structured reason (unknown name, invalid arguments,
 * native route, …) or the connector consent ask. It never executes the inner
 * tool itself — that would run it under `call_mcp_tool`'s permission identity.
 */

export const MCP_CAPABILITY_TOOL_NAMES = new Set([
  "search_mcp_tools",
  "call_mcp_tool",
  "run_mcp_script"
]);

export interface McpCapabilityToolDeps {
  searchMcpTools?: (args: Record<string, unknown>) => Promise<string>;
  callMcpTool?: (args: Record<string, unknown>) => Promise<string>;
  /** Each call the program makes runs as its inner `mcp_*` tool through the batch's nested-call channel. */
  runMcpScript?: (args: Record<string, unknown>) => Promise<string>;
}

const UNAVAILABLE = JSON.stringify({
  success: false,
  code: "unavailable",
  hint: "MCP integrations are not available in this runtime."
});

/** Returns null when `name` is not an MCP capability tool. */
export async function handleMcpCapabilityTool(
  name: string,
  args: Record<string, unknown>,
  deps: McpCapabilityToolDeps
): Promise<string | null> {
  if (!MCP_CAPABILITY_TOOL_NAMES.has(name)) return null;
  if (name === "search_mcp_tools") {
    return deps.searchMcpTools ? deps.searchMcpTools(args) : UNAVAILABLE;
  }
  if (name === "run_mcp_script") {
    return deps.runMcpScript ? deps.runMcpScript(args) : UNAVAILABLE;
  }
  return deps.callMcpTool ? deps.callMcpTool(args) : UNAVAILABLE;
}
