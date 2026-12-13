// ── Research sources beside the web ──────────────────────────────────────
// `deep_research` may search a bundled integration that declares itself a
// research source (`BundledMcpDefinition.researchSearch`), for a chat whose
// project has it on and connected. The call is the host's, on the user's
// behalf, so it passes the host tool policy: the tool must be listed and
// read-only, on in settings, and allowed outright by the permission rules.
import { bridgedMcpToolName, linkedResultsOf, type ResearchSearchSource } from "@mokun/runtime";

import { BUNDLED_MCP_SERVERS } from "./bundled-mcp.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { hostToolPolicy } from "./mcp-host-tool-policy.js";
import type { SessionScope } from "./session-scope.js";

/** The research sources this chat may search now; none while its MCP stack has not started. */
export function researchSearchSourcesFor(
  ctx: Pick<GuiRuntimeContext, "mcpStacks" | "permissionPolicy">,
  scope: Pick<SessionScope, "sessionId" | "workspaceOverride">
): ResearchSearchSource[] {
  const stack = ctx.mcpStacks.peek(ctx.mcpStacks.rootFor(scope));
  if (!stack) return [];
  const connected = new Set(stack.surface().connected);
  return BUNDLED_MCP_SERVERS.flatMap((server): ResearchSearchSource[] => {
    const declared = server.researchSearch;
    if (!declared || !connected.has(server.name)) return [];
    const toolName = bridgedMcpToolName(server.name, declared.tool);
    const tool = stack.tools.find((entry) => entry.name === toolName);
    if (!tool?.readOnly) return [];
    const verdict = hostToolPolicy(ctx, stack, {
      serverId: server.name,
      toolName: declared.tool,
      sessionId: scope.sessionId
    });
    if (!verdict.allowed) return [];
    return [
      {
        id: server.name,
        search: async (query) =>
          linkedResultsOf(await tool.execute(JSON.stringify({ [declared.queryArgument]: query })))
      }
    ];
  });
}
