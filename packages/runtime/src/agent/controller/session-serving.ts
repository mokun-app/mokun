// ── Agent controller serving-stack adapters ──────────────────────────────
// Live serving identity, context-window, and history-budget resolution the
// `AgentController` reads through its deps getters. Only the composition root
// knows the active gateway per role, discovered windows, and settings.
//
// Every adapter is bound to ONE session's store: its composer pick
// (`activeProvider` + `activeModel`) decides the `main` gateway, endpoint and
// window. Nothing here reads the settings provider as "the" main provider.
import { DEFAULT_MAX_CONTEXT_TOKENS } from "@mokun/core";
import {
  LOCAL_DEFAULT_MAX_CONTEXT_MESSAGES,
  resolveMaxContextMessages,
  resolveServingModelRuntimeProfile
} from "../../models/model-runtime-profile.js";
import { resolveEffectiveReliabilityTier } from "../../models/model-adaptivity.js";
import {
  capabilityIdentityFromDescriptor,
  getObservedServedModel,
  getServingModelDescriptor
} from "../../models/serving-model-registry.js";
import {
  contextWindowResolveOptions,
  promptWindowTokens,
  resolveContextWindow,
  type ResolvedContextWindow
} from "../../models/context-window-resolve.js";
import {
  defaultMainModelPick,
  resolvePickProvider,
  resolveSessionMainModelPick,
  type MainModelPick
} from "../../models/role-provider-policy.js";
import {
  forwardingGateway,
  type RoleGatewayRegistry
} from "../../provider/role-gateway-registry.js";
import { getProviderConnectionInfo } from "../../provider/provider-factory.js";
import { isSelfHostedProviderUrl } from "../../models/provider-url-utils.js";
import { modelsDevNeedsPriming, primeModelsDevModel } from "../../models/models-dev-catalog.js";
import { resolveLiveServingClass } from "../../models/serving-class.js";
import { resolveProviderSupport } from "../../provider/wire-support-evidence.js";
import type { AgentControllerDeps } from "./agent-controller-deps.js";
import type { AppSettings } from "../../settings/app-settings.js";
import type { ContextWindowCache } from "../../models/context-window-cache.js";
import type { ModelSelectionStore } from "../../models/model-selection-store.js";
import type { AgentStore } from "../store/agent-store.js";
import type { WarmTurnSurface } from "../side-call/warm-side-call.js";
import type { ForkServing } from "../warm-side-call-run.js";
import type { ModelRole } from "../../models/types.js";
import type { ProbeHeaders } from "../../models/serving-metadata-probe.js";
import type { ProviderGateway } from "../../models/provider-types.js";
import type { ServingClass } from "../task-harness/task-harness-types.js";

/** What the serving decisions read of the process that holds the chats. */
export interface ServingHost {
  settings: AppSettings;
  selectionStore: Pick<ModelSelectionStore, "peekDefaultModel">;
  roleGateways: RoleGatewayRegistry;
  contextWindowCache: ContextWindowCache;
  sessionHost: { liveScopes(): readonly { store: AgentStore }[] };
  reportError(source: string, error: unknown): void;
}

type ServingContext = NonNullable<
  ReturnType<NonNullable<AgentControllerDeps["getServingContext"]>>
>;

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
function servingGatewayIn(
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
function servingConnectionOf(
  ctx: ServingHost,
  store: AgentStore,
  provider?: string
): { baseUrl: string; apiKey: string } {
  return provider
    ? getProviderConnectionInfo({ ...ctx.settings, provider })
    : mainConnectionOf(ctx, store);
}

function resolveLiveServingIdentity(
  ctx: ServingHost,
  store: AgentStore,
  modelId: string,
  role: ModelRole = "main"
) {
  const gateway = gatewayForRoleIn(ctx, store, role);
  const endpointUrl = gateway.getEndpointUrl?.() ?? mainConnectionOf(ctx, store).baseUrl;
  const provider = gateway.getProviderIdentity?.() ?? mainPickOf(ctx, store).provider;
  const identity = capabilityIdentityFromDescriptor(
    getServingModelDescriptor(endpointUrl, modelId),
    {
      ...(provider ? { provider } : {}),
      ...(endpointUrl ? { endpointUrl } : {})
    }
  );
  return { identity, provider };
}

export function resolveLiveModelProfile(
  ctx: ServingHost,
  store: AgentStore,
  modelId: string,
  role?: ModelRole
) {
  return resolveServingModelRuntimeProfile(
    modelId,
    resolveLiveServingIdentity(ctx, store, modelId, role).identity
  );
}

function configuredPromptTokens(ctx: ServingHost): number {
  return Math.max(8_192, Number(ctx.settings.maxContextTokens ?? DEFAULT_MAX_CONTEXT_TOKENS));
}

/**
 * The context window the serving stack actually has, with where it came from.
 *
 * A discovered window is a ceiling, never a target: it can only narrow a
 * setting that overshoots what the server loaded. Both the prompt budget and
 * the completion budget read this, so the two halves of the request envelope
 * can no longer disagree about how much room exists.
 */
export function resolveServedContextWindowWithSource(
  ctx: ServingHost,
  store: AgentStore,
  role: ModelRole = "main",
  modelId?: string,
  explicitProvider?: string
): ResolvedContextWindow {
  const configured = configuredPromptTokens(ctx);
  const roleGateway = servingGatewayIn(ctx, store, role, explicitProvider);
  const baseUrl =
    roleGateway.getEndpointUrl?.() ?? servingConnectionOf(ctx, store, explicitProvider).baseUrl;
  const activeModel = modelId ?? store.getState().activeModel;
  const provider =
    roleGateway.getProviderIdentity?.() ?? explicitProvider ?? mainPickOf(ctx, store).provider;
  const discovered = baseUrl ? ctx.contextWindowCache.get(baseUrl, activeModel) : undefined;
  return resolveContextWindow(
    configured,
    discovered,
    ctx.settings.autoDetectContextLength !== false,
    contextWindowResolveOptions({
      ...(baseUrl ? { providerUrl: baseUrl } : {}),
      ...(provider ? { provider } : {}),
      ...(activeModel ? { modelId: activeModel } : {})
    })
  );
}

/** The served context window in tokens ({@link resolveServedContextWindowWithSource}). */
export function resolveServedContextWindow(
  ctx: ServingHost,
  store: AgentStore,
  role: ModelRole = "main",
  modelId?: string
): number {
  return resolveServedContextWindowWithSource(ctx, store, role, modelId).tokens;
}

/** Set the session's context meter from the cached window — no probe. */
export function applyContextWindowMeter(ctx: ServingHost, store: AgentStore): void {
  const { tokens, source } = resolveServedContextWindowWithSource(ctx, store);
  store.setState((prev) =>
    prev.maxContextTokens === tokens && prev.contextWindowSource === source
      ? prev
      : { ...prev, maxContextTokens: tokens, contextWindowSource: source }
  );
}

/**
 * Bring the session's context meter (`maxContextTokens`) in line with its
 * pick: probe the served window when auto-detect is on, then resolve it the
 * same way the prompt budget does. Probe failures keep the configured window.
 */
export async function refreshContextWindowMeter(
  ctx: ServingHost,
  store: AgentStore,
  options: { force?: boolean } = {}
): Promise<void> {
  const { model } = mainPickOf(ctx, store);
  const gateway = gatewayForRoleIn(ctx, store, "main");
  const endpoint = gateway.getEndpointUrl?.() ?? mainConnectionOf(ctx, store).baseUrl;
  if (ctx.settings.autoDetectContextLength !== false && endpoint && model) {
    try {
      const provider = gateway.getProviderIdentity?.() ?? mainPickOf(ctx, store).provider;
      await ctx.contextWindowCache.refresh(endpoint, model, {
        force: options.force === true,
        ...(provider ? { provider } : {}),
        ...probeHeadersOf(gateway)
      });
    } catch (error) {
      // Boot can probe before the IPC server (and its reporter) exists.
      if (typeof ctx.reportError === "function") ctx.reportError("provider", error);
      else console.error("[gui-server] context window probe failed:", error);
    }
  }
  await primeCatalogWindow(ctx, store);
}

/**
 * models.dev carries a hosted provider's real window (a known open-weight
 * family row only knows the architecture maximum) and the window of a model no
 * catalog row knows; a submit would otherwise prime it on its first turn only.
 * A self-hosted server's window comes from the server, so only an unreported
 * one is primed there. The meter is re-applied once the lookup settled.
 */
async function primeCatalogWindow(ctx: ServingHost, store: AgentStore): Promise<void> {
  const { model } = mainPickOf(ctx, store);
  const gateway = gatewayForRoleIn(ctx, store, "main");
  const endpoint = gateway.getEndpointUrl?.() ?? mainConnectionOf(ctx, store).baseUrl;
  applyContextWindowMeter(ctx, store);
  const hosted = !!endpoint && !isSelfHostedProviderUrl(endpoint);
  if (model && (hosted || store.getState().contextWindowSource === "assumed")) {
    await primeModelsDevModel(
      model,
      gateway.getProviderIdentity?.() ?? mainPickOf(ctx, store).provider,
      {},
      endpoint
    );
    applyContextWindowMeter(ctx, store);
  }
}

/**
 * The gateway's own auth for discovery probes. A key-guarded server (vLLM
 * `--api-key`, authenticated LM Studio, proxies) answers 401 to an anonymous
 * probe and the window silently falls back to the assumed default.
 */
function probeHeadersOf(gateway: ProviderGateway): { headers?: ProbeHeaders } {
  const headers = gateway.getProbeHeaders?.();
  return headers && Object.keys(headers).length > 0 ? { headers } : {};
}

/**
 * The meter's triggers: a pick change (switch, new chat, `setModel`, a Settings
 * provider change) refreshes it for the session's own model; the end of a run
 * re-plans it when a hosted endpoint has reported a different served model (an
 * Azure deployment name, a relay alias) — the catalog lookup follows that id.
 */
export function watchContextWindowMeter(ctx: ServingHost, store: AgentStore): () => void {
  const keyOf = (state: { activeProvider: string; activeModel: string }) =>
    `${state.activeProvider}\0${state.activeModel}`;
  const servedOf = () => {
    const endpoint = gatewayForRoleIn(ctx, store, "main").getEndpointUrl?.();
    return getObservedServedModel(endpoint, store.getState().activeModel);
  };
  let pickKey = keyOf(store.getState());
  let generating = store.getState().generating;
  let served = servedOf();
  return store.subscribe((state) => {
    const next = keyOf(state);
    if (next !== pickKey) {
      pickKey = next;
      served = servedOf();
      // A self-hosted server may have been reloaded since the window was read:
      // choosing a model asks it again instead of trusting the cache.
      const endpoint = gatewayForRoleIn(ctx, store, "main").getEndpointUrl?.();
      void refreshContextWindowMeter(ctx, store, {
        force: !!endpoint && isSelfHostedProviderUrl(endpoint)
      });
      return;
    }
    if (generating === state.generating) return;
    generating = state.generating;
    if (generating) return;
    const observed = servedOf();
    // A models.dev lookup that met an outage is due again once its cooldown passed.
    const { model, provider: pickProvider } = mainPickOf(ctx, store);
    const provider = gatewayForRoleIn(ctx, store, "main").getProviderIdentity?.() ?? pickProvider;
    if (observed === served && !(model && modelsDevNeedsPriming(model, provider))) return;
    served = observed;
    void primeCatalogWindow(ctx, store);
  });
}

/** Prompt budget = served window minus the settings safety buffer (5–50 %). */
export function resolveMaxPromptTokens(
  ctx: ServingHost,
  store: AgentStore,
  pick?: MainModelPick
): number {
  const safetyBuffer = Math.max(5, Math.min(50, Number(ctx.settings.safetyBufferPercent ?? 10)));
  // The provider's input cap, when below the window, bounds the prompt side only.
  const window = promptWindowTokens(
    resolveServedContextWindowWithSource(ctx, store, "main", pick?.model, pick?.provider)
  );
  return Math.floor(window * ((100 - safetyBuffer) / 100));
}

/**
 * How long a send waits for the window probe. A local server answers in
 * milliseconds or refuses at once, so a longer wait means the probe would not
 * have helped this turn; it finishes in the background for the next one.
 * @provenance design
 */
export const SEND_PROBE_WAIT_MS = 1_000;

/**
 * Refresh the discovered context window for the role's endpoint (or `options.provider`'s) before assembly.
 * A send waits at most {@link SEND_PROBE_WAIT_MS} and then plans from the cached
 * window (the fail-open budget); a forced re-probe, which follows a rejected
 * prompt and sizes its retry from the answer, waits for the probe.
 */
export async function prepareServingModel(
  ctx: ServingHost,
  store: AgentStore,
  role: ModelRole,
  modelId: string,
  options: { force?: boolean; provider?: string } = {}
): Promise<void> {
  try {
    const roleGateway = servingGatewayIn(ctx, store, role, options.provider);
    const roleEndpoint = roleGateway.getEndpointUrl?.();
    const fallbackEndpoint = servingConnectionOf(ctx, store, options.provider).baseUrl;
    const endpoint = roleEndpoint || fallbackEndpoint;
    if (!endpoint || !modelId) return;
    const provider =
      roleGateway.getProviderIdentity?.() ?? options.provider ?? mainPickOf(ctx, store).provider;
    await ctx.contextWindowCache.refresh(endpoint, modelId, {
      ...(options.force ? { force: true } : { waitMs: SEND_PROBE_WAIT_MS }),
      ...(provider ? { provider } : {}),
      ...probeHeadersOf(roleGateway)
    });
    // A forced re-probe follows a rejected prompt: the meter shows the result.
    if (options.force && role === "main") applyContextWindowMeter(ctx, store);
  } catch (error) {
    // Discovery is enrichment. Provider calls keep their existing fail-open path.
    ctx.reportError("provider", error);
  }
}

/**
 * Serving-stack advisories: everything the KV/context/profile signals need
 * that only the composition root knows.
 */
export function buildServingContext(
  ctx: ServingHost,
  store: AgentStore
): ServingContext | undefined {
  const modelId = store.getState().activeModel;
  if (!modelId) return undefined;
  const { baseUrl } = mainConnectionOf(ctx, store);
  const profile = resolveLiveModelProfile(ctx, store, modelId);
  const modelIdentity = getServingModelDescriptor(baseUrl, modelId);
  const { identity, provider } = resolveLiveServingIdentity(ctx, store, modelId);
  return {
    modelId,
    modelProfile: {
      label: profile.label,
      ...(profile.speculativeDecoding ? { speculativeDecoding: profile.speculativeDecoding } : {})
    },
    ...(ctx.settings.autoDetectContextLength === false
      ? { configuredPromptTokens: configuredPromptTokens(ctx) }
      : {}),
    // The reply half of the envelope. Without it the advisor can only see
    // whether the PROMPT fits and reports "fine" while every tool turn
    // overcommits the window by tens of thousands of tokens.
    completionMaxTokens: profile.toolLoopMaxTokens,
    ...(modelIdentity ? { modelIdentity } : {}),
    ...(baseUrl ? { discovered: ctx.contextWindowCache.get(baseUrl, modelId) } : {}),
    providerSupport: resolveProviderSupport({ provider, modelId, identity })
  };
}

/** The live serving class of a session's main model (the endpoint it runs on and its reliability tier). */
export function resolveGuiServingClass(ctx: ServingHost, store: AgentStore): ServingClass {
  const { baseUrl } = mainConnectionOf(ctx, store);
  const modelId = store.getState().activeModel;
  const mainGateway = gatewayForRoleIn(ctx, store, "main");
  return resolveLiveServingClass(
    {
      endpointUrl: mainGateway.getEndpointUrl?.(),
      settingsBaseUrl: baseUrl,
      gatewayIdentity: mainGateway.getProviderIdentity?.(),
      settingsProvider: mainPickOf(ctx, store).provider
    },
    modelId
      ? resolveEffectiveReliabilityTier(
          resolveLiveModelProfile(ctx, store, modelId),
          ctx.settings.modelReliabilityTierOverride
        )
      : undefined
  );
}

/** Recent-message restore limit, sized by the live serving class. */
export function resolveGuiMaxContextMessages(ctx: ServingHost, store: AgentStore): number {
  const configured = ctx.settings.maxContextMessages ?? LOCAL_DEFAULT_MAX_CONTEXT_MESSAGES;
  return resolveMaxContextMessages(configured, resolveGuiServingClass(ctx, store));
}
