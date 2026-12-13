// ── MCP Apps host wiring ─────────────────────────────────────────────────
// The runtime owns the view host (`mcp/mcp-app-view.ts`); this binds it to the
// MCP stack of the project the view's chat belongs to and the tool policy a
// view-initiated call must pass: settings-disabled servers/tools and
// permission rules. A view has no approval dialog, so anything a rule does not
// allow outright (deny or ask) is refused.
import type { McpAppHost } from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import type { McpStack } from "./mcp-stack.js";
import { hostToolPolicy } from "./mcp-host-tool-policy.js";

type McpAppHostContext = Pick<GuiRuntimeContext, "mcpStacks" | "permissionPolicy" | "sessionHost">;

export function buildMcpAppHost(ctx: McpAppHostContext): McpAppHost {
  const stackOf = (sessionId: string | undefined): McpStack | undefined => {
    const scope = sessionId ? ctx.sessionHost.get(sessionId) : undefined;
    return ctx.mcpStacks.peek(scope ? ctx.mcpStacks.rootFor(scope) : ctx.mcpStacks.focusedRoot());
  };
  return {
    bridge: (sessionId) => {
      const stack = stackOf(sessionId);
      return stack && stack.surface().configured.length > 0 ? stack.bridge : null;
    },
    toolPolicy: ({ serverId, toolName, sessionId }) =>
      // Eligibility already required readOnlyHint && !destructiveHint.
      hostToolPolicy(ctx, stackOf(sessionId), { serverId, toolName })
  };
}
