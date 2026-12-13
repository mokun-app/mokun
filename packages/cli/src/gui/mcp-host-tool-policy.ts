// ── Host-initiated MCP calls ──────────────────────────────────────────────
// A call the host makes on the user's behalf (an MCP App view, a research
// source) has no approval dialog. It runs only when the server and the tool
// are on in settings and a permission rule allows it outright; deny or ask
// refuse it.
import { bridgedMcpToolName } from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import type { McpStack } from "./mcp-stack.js";

export type HostToolVerdict = { allowed: true } | { allowed: false; reason: string };

/** Whether the host may call `serverId`'s `toolName` read-only for the user, in `stack`'s project. */
export function hostToolPolicy(
  ctx: Pick<GuiRuntimeContext, "mcpStacks" | "permissionPolicy">,
  stack: McpStack | undefined,
  call: { serverId: string; toolName: string; sessionId?: string | undefined }
): HostToolVerdict {
  const { serverId, toolName } = call;
  const surface = stack?.surface();
  if ((surface?.disabledNames ?? []).includes(serverId)) {
    return { allowed: false, reason: `MCP server "${serverId}" is turned off in settings.` };
  }
  if ((surface?.disabledTools[serverId] ?? []).includes(toolName)) {
    return { allowed: false, reason: `"${toolName}" is turned off in MCP settings.` };
  }
  const bridged = bridgedMcpToolName(serverId, toolName);
  const evaluation = ctx.permissionPolicy.evaluate({
    tool: bridged,
    // Callers admit read-only tools only.
    risk: "low",
    workspaceRoot: stack?.root ?? ctx.mcpStacks.focusedRoot(),
    ...(call.sessionId ? { sessionId: call.sessionId } : {}),
    facts: { toolName: bridged, mcpServerId: serverId }
  });
  return evaluation.decision === "allow"
    ? { allowed: true }
    : { allowed: false, reason: `"${toolName}" is blocked by a permission rule.` };
}
