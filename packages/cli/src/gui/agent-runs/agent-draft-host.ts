// ── Describe -> draft (GUI server) ──────────────────────────────────────────
// Gathers what the app has (builtin tools, connected MCP servers), picks the
// model's gateway and hands the description to the runtime's draft turn
// (`draftAgentFromDescription`). Nothing is saved.
import {
  buildPermissionCatalog,
  draftAgentFromDescription,
  getProviderConnectionInfo,
  resolveChatToolSurface,
  resolveLiveProviderContext,
  resolveServingClass,
  type AgentDraftCatalog,
  type AgentsHost
} from "@mokun/runtime";

import type { GuiRuntimeContext } from "../gui-runtime-context.js";
import { appDefaultPickOf } from "../wire-agent-controller-serving.js";

/** The agent dialogs act on the project in front. */
const focusedStack = (ctx: GuiRuntimeContext) => ctx.mcpStacks.peek(ctx.mcpStacks.focusedRoot());

/** The tools an agent may list: the builtin chat surface and every live MCP tool by its server. */
export function agentDraftCatalog(ctx: GuiRuntimeContext): AgentDraftCatalog {
  const byServer = new Map<string, { tools: string[] }>();
  for (const tool of focusedStack(ctx)?.tools ?? []) {
    const own = byServer.get(tool.serverId) ?? { tools: [] };
    own.tools.push(tool.name);
    byServer.set(tool.serverId, own);
  }
  return {
    tools: resolveChatToolSurface(),
    mcpServers: [...byServer].map(([id, own]) => ({ id, ...own }))
  };
}

/** The permission editor's catalog: configured servers (connected or not) and their live tools. */
export function permissionCatalogRoute(
  ctx: GuiRuntimeContext
): ReturnType<AgentsHost["listAgentPermissionCatalog"]> {
  return buildPermissionCatalog({
    servers: (focusedStack(ctx)?.enabledServers ?? []).map((server) => server.name),
    tools: focusedStack(ctx)?.tools ?? []
  });
}

export async function draftAgentRoute(
  ctx: GuiRuntimeContext,
  params: Parameters<AgentsHost["draftAgent"]>[0]
): Promise<Awaited<ReturnType<AgentsHost["draftAgent"]>>> {
  const pick = params.model
    ? { provider: params.model.provider, model: params.model.id }
    : appDefaultPickOf(ctx);
  if (!pick.model) return { success: false, error: "No model is selected" };
  const gateway = ctx.roleGateways.gatewayForRole("main", pick);
  const live = resolveLiveProviderContext({
    endpointUrl: gateway.getEndpointUrl?.(),
    settingsBaseUrl: getProviderConnectionInfo({ ...ctx.settings, provider: pick.provider })
      .baseUrl,
    gatewayIdentity: gateway.getProviderIdentity?.(),
    settingsProvider: pick.provider
  });
  const result = await draftAgentFromDescription({
    gateway,
    modelId: pick.model,
    servingClass: resolveServingClass(live),
    description: params.text,
    catalog: agentDraftCatalog(ctx),
    ...(params.locale ? { locale: params.locale } : {})
  });
  if (result.ok) return { success: true, draft: result.draft, warnings: result.warnings };
  return {
    success: false,
    error: result.detail ? `${result.reason}: ${result.detail}` : result.reason
  };
}
