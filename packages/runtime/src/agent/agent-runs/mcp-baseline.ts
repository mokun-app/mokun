/**
 * The harness tool an agent run needs to use the MCP servers its grants name:
 * `enable_mcp_server` loads a server's tools onto the wire and asks by default.
 * Naming a server in the grants is the user's decision to use it, so loading
 * exactly that server passes unasked; any other server still asks. Finding
 * (`search_mcp_tools`) and calling (`call_mcp_tool`, which runs as the inner
 * `mcp_<server>_<tool>` call) need no rule here: the first never asks and the
 * second is judged by the grants themselves.
 */

import { type ParsedPermissionRule } from "../../permissions/permission-rules.js";
import { classifyGrant } from "./grant-classify.js";

export const MCP_BASELINE_TOOL = "enable_mcp_server";

/** One allow rule per MCP server (server-wide or per-tool grant) the grants name. */
export function mcpBaselineRules(grants: readonly string[]): ParsedPermissionRule[] {
  const servers = new Set<string>();
  for (const grant of grants) {
    const kind = classifyGrant(grant);
    if (kind.kind === "server" || kind.kind === "tool") servers.add(kind.segment);
  }
  return [...servers].sort().map((server) => ({
    raw: `${MCP_BASELINE_TOOL}(${server})`,
    decision: "allow" as const,
    source: "session" as const,
    tools: [MCP_BASELINE_TOOL],
    mcpServer: server
  }));
}
