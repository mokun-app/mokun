// ── Describe -> draft (GUI server) ──────────────────────────────────────────
// Gathers what the app has (builtin tools, connected MCP servers), picks the
// model's gateway and hands the description to the runtime's draft turn
// (`draftAgentFromDescription`). Nothing is saved.
import { buildPermissionCatalog } from "./permission-catalog.js";
import { defaultMainModelPick } from "../../models/role-provider-policy.js";
import { draftAgentFromDescription } from "./agent-draft.js";
import { type AgentDraftCatalog } from "./agent-draft-brief.js";
import { resolveChatToolSurface } from "../../tools/chat-tool-surface.js";
import { resolveLiveServingClass } from "../../models/serving-class.js";
import type { AgentsHost } from "./agents-ipc-wire.js";
import type { AppSettings } from "../../settings/app-settings.js";
import type { ModelEndpoints } from "./run-host-views.js";
import type { ModelSelectionStore } from "../../models/model-selection-store.js";
import type { RoleGatewayRegistry } from "../../provider/role-gateway-registry.js";

/** What drafting an agent reads of its host: the project in front with its tool servers, and how a model is reached. */
export interface DraftHost {
  settings: AppSettings;
  selectionStore: Pick<ModelSelectionStore, "peekDefaultModel">;
  roleGateways: Pick<RoleGatewayRegistry, "gatewayForPick">;
  modelEndpoints: Pick<ModelEndpoints, "connectionInfo">;
  mcpStacks: {
    focusedRoot(): string;
    peek(root: string):
      | {
          readonly enabledServers: readonly { name: string }[];
          readonly tools: Parameters<typeof buildPermissionCatalog>[0]["tools"];
        }
      | undefined;
  };
}

/** The agent dialogs act on the project in front. */
const focusedStack = (ctx: Pick<DraftHost, "mcpStacks">) =>
  ctx.mcpStacks.peek(ctx.mcpStacks.focusedRoot());

/** The tools an agent may list: the builtin chat surface and every live MCP tool by its server. */
export function agentDraftCatalog(ctx: Pick<DraftHost, "mcpStacks">): AgentDraftCatalog {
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
  ctx: Pick<DraftHost, "mcpStacks">
): ReturnType<AgentsHost["listAgentPermissionCatalog"]> {
  return buildPermissionCatalog({
    servers: (focusedStack(ctx)?.enabledServers ?? []).map((server) => server.name),
    tools: focusedStack(ctx)?.tools ?? []
  });
}

export async function draftAgentRoute(
  ctx: DraftHost,
  params: Parameters<AgentsHost["draftAgent"]>[0]
): Promise<Awaited<ReturnType<AgentsHost["draftAgent"]>>> {
  const pick = params.model
    ? { provider: params.model.provider, model: params.model.id }
    : defaultMainModelPick(ctx.settings, ctx.selectionStore.peekDefaultModel());
  if (!pick.model) return { success: false, error: "No model is selected" };
  const gateway = ctx.roleGateways.gatewayForPick(pick);
  const servingClass = resolveLiveServingClass({
    endpointUrl: gateway.getEndpointUrl?.(),
    settingsBaseUrl: ctx.modelEndpoints.connectionInfo({ ...ctx.settings, provider: pick.provider })
      .baseUrl,
    gatewayIdentity: gateway.getProviderIdentity?.(),
    settingsProvider: pick.provider
  });
  const result = await draftAgentFromDescription({
    gateway,
    modelId: pick.model,
    servingClass,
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
