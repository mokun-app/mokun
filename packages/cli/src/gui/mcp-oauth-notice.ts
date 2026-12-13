import { elicitationConversationFor, type McpOAuthNotice } from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import type { SessionScope } from "./session-scope.js";

/**
 * The chat an MCP server's request belongs to — the one whose tool call is in
 * flight (in any project's stack: a pooled server is shared), else the chat in
 * front.
 */
export function mcpServerScope(
  ctx: Pick<GuiRuntimeContext, "mcpStacks" | "sessionHost">,
  serverId: string
): SessionScope {
  const owner = elicitationConversationFor(ctx.mcpStacks, serverId);
  return (owner && ctx.sessionHost.get(owner)) || ctx.sessionHost.focused;
}

/** Sign-in notices already shown in this process, per server and reason: a reload must not repeat one. */
const shownSignInNotices = new WeakMap<object, Set<string>>();

/** Tells the user, in that chat, what a sign-in did differently from the server's config or why none ran. */
export function noticeMcpOAuth(
  ctx: Pick<GuiRuntimeContext, "mcpStacks" | "sessionHost">,
  serverId: string,
  notice: McpOAuthNotice
): void {
  const scope = mcpServerScope(ctx, serverId);
  if (notice.kind === "callback_port_busy") {
    scope.store.applyNotice("mcp_callback_port_busy", { server: serverId, port: notice.port });
    return;
  }
  const shown = shownSignInNotices.get(ctx.mcpStacks) ?? new Set<string>();
  shownSignInNotices.set(ctx.mcpStacks, shown);
  const key = `${serverId}:${notice.reason}`;
  if (shown.has(key)) return;
  shown.add(key);
  scope.store.applyNotice("mcp_sign_in_required", { server: serverId, reason: notice.reason });
}
