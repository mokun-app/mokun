// Which model and endpoint a chat runs on: its pick, the gateway and the connection.
import type { AppSettings } from "../../settings/app-settings.js";
import type { ModelSelectionStore } from "../../models/model-selection-store.js";
import {
  type RoleGatewayRegistry,
  forwardingGateway
} from "../../provider/role-gateway-registry.js";
import type { ContextWindowCache } from "../../models/context-window-cache.js";
import type { AgentStore } from "../store/agent-store.js";
import {
  type MainModelPick,
  defaultMainModelPick,
  resolveSessionMainModelPick,
  resolvePickProvider
} from "../../models/role-provider-policy.js";
import { getProviderConnectionInfo } from "../../provider/provider-factory.js";
import type { ModelRole } from "../../models/types.js";
import type { ProviderGateway } from "../../models/provider-types.js";
import type { WarmTurnSurface } from "../side-call/warm-side-call.js";
import type { ForkServing } from "../warm-side-call-run.js";

/** What the serving decisions read of the process that holds the chats. */
export interface ServingHost {
  settings: AppSettings;
  selectionStore: Pick<ModelSelectionStore, "peekDefaultModel">;
  roleGateways: RoleGatewayRegistry;
  contextWindowCache: ContextWindowCache;
  sessionHost: { liveScopes(): readonly { store: AgentStore }[] };
  reportError(source: string, error: unknown): void;
}

/** The session's composer pick, read live from the store the caller is bound to. */
export function mainPickOf(ctx: ServingHost, store: AgentStore): MainModelPick {
  const state = store.getState();
  return {
    provider: state.activeProvider.trim() || defaultMainModelPick(ctx.settings).provider,
    model: state.activeModel
  };
}

/**
 * The pick a new chat starts with. An empty `settings.defaultModel` falls back
 * to the selection store's default — never an empty `activeModel`.
 */
export function appDefaultPickOf(ctx: ServingHost): MainModelPick {
  return defaultMainModelPick(ctx.settings, ctx.selectionStore.peekDefaultModel());
}

/** The pick a persisted chat resumes with (complete pick, else the app default). */
export function sessionPickOf(
  ctx: ServingHost,
  session: Parameters<typeof resolveSessionMainModelPick>[0]
): MainModelPick {
  return resolveSessionMainModelPick(session, ctx.settings, ctx.selectionStore.peekDefaultModel());
}

/**
 * Base URL of every model endpoint a live chat can call: each chat's main pick
 * (the app default before any chat exists).
 * The embedding model reads them to stay off a GPU a local server shares
 * (`resolveEmbeddingDevice`).
 */
export function* liveModelServerUrls(ctx: ServingHost): Generator<string> {
  const scopes = ctx.sessionHost.liveScopes();
  const picks =
    scopes.length > 0
      ? scopes.map((scope) => mainPickOf(ctx, scope.store))
      : [appDefaultPickOf(ctx)];
  for (const pick of picks) {
    const provider = resolvePickProvider(ctx.settings, pick);
    yield getProviderConnectionInfo({ ...ctx.settings, provider }).baseUrl;
  }
}

/** Gateway every role of this session runs on: its pick's provider. */
export function gatewayForRoleIn(
  ctx: ServingHost,
  store: AgentStore,
  _role: ModelRole
): ProviderGateway {
  return ctx.roleGateways.gatewayForPick(mainPickOf(ctx, store));
}

/** Stable handle on this session's `main` gateway; follows pick + provider hot-swaps. */
export function mainGatewayOf(ctx: ServingHost, store: AgentStore): ProviderGateway {
  return forwardingGateway(() => gatewayForRoleIn(ctx, store, "main"));
}

/**
 * Pin an idle fork to the conversation it forks, at schedule time. The pass
 * runs later — after a session switch has rewritten the store — so reading the
 * pick then would send this chat's history to the next chat's provider and
 * model (a local chat could land on a hosted one). Memory extraction
 * runs on this pick — the same warm prefix, no second model.
 */
export function pinIdleForkServing(
  ctx: ServingHost,
  store: AgentStore,
  surface: WarmTurnSurface | undefined
): ForkServing {
  const pick = mainPickOf(ctx, store);
  return {
    gateway: ctx.roleGateways.gatewayForPick(pick),
    modelId: pick.model,
    surface
  };
}

/**
 * Base URL + key of this session's `main` provider from settings. The key is
 * redacted unless `redact: false` (host-side requests that must authenticate).
 */
export function mainConnectionOf(
  ctx: ServingHost,
  store: AgentStore,
  options: { redact?: boolean } = {}
): { baseUrl: string; apiKey: string } {
  return getProviderConnectionInfo(
    { ...ctx.settings, provider: mainPickOf(ctx, store).provider },
    options
  );
}

/** Endpoint the session's main model is served from. */
export function mainEndpointUrlOf(
  ctx: ServingHost,
  store: AgentStore,
  gateway: ProviderGateway
): string {
  return gateway.getEndpointUrl?.() ?? mainConnectionOf(ctx, store).baseUrl;
}

/** The gateway a role runs on, or the explicit provider's (a sub-agent serving on another model). */
export function servingGatewayIn(
  ctx: ServingHost,
  store: AgentStore,
  role: ModelRole,
  provider?: string
): ProviderGateway {
  return provider
    ? ctx.roleGateways.gatewayForProvider(provider)
    : gatewayForRoleIn(ctx, store, role);
}

/** Base URL + key of the explicit provider, else of the session's main provider. */
export function servingConnectionOf(
  ctx: ServingHost,
  store: AgentStore,
  provider?: string
): { baseUrl: string; apiKey: string } {
  return provider
    ? getProviderConnectionInfo({ ...ctx.settings, provider })
    : mainConnectionOf(ctx, store);
}
