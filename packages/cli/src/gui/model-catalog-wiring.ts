// ── Model catalog wiring ─────────────────────────────────────────────────────
// Connects `ctx.modelDiscovery` (the catalog owner) to the host: the pickers'
// list follows the settings provider's catalog, every status change reaches
// the clients, and the serving probes run once a provider listed live.
import {
  ContextWindowCache,
  ReasoningCapabilityCache,
  type AgentStore,
  type ModelRole,
  type CatalogRefreshOutcome,
  type ModelChoice,
  buildModelChoices,
  chatgptPlanSession,
  onProviderAuthRejected,
  getLearnedProviderContextLimit,
  getServingModelDescriptor,
  isServedContextWindow,
  modelChoiceFactsResolver,
  pauseOf,
  providerCredential,
  providerLabelOf,
  type AppSettings,
  type ProviderModelRef,
  type ReasoningCapability,
  enabledModelsForPicker,
  getProviderConnectionInfo,
  listingDecidesAvailability,
  noteSuppressedError,
  unavailableEnabledModels
} from "@mokun/runtime";

import { credentialEvidence } from "./connected-providers-wiring.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import {
  gatewayForRoleIn,
  mainConnectionOf,
  prepareServingModel,
  refreshContextWindowMeter
} from "./wire-agent-controller-serving.js";

/**
 * The probe caches, reading `/models` facts from the catalog owner's listing
 * before they fetch: reasoning-capability discovery drives the thinking picker
 * and the capability-gated `reasoning_effort: "none"` wire signal (static
 * family heuristics on any failure); context-window discovery caps the
 * configured prompt budget so an oversized setting is not found out by a
 * rejected request.
 */
export function createServingProbeCaches(ctx: GuiRuntimeContext): void {
  const heldListing = (baseUrl: string) => ctx.modelDiscovery.listingFor(baseUrl);
  ctx.reasoningCapabilityCache = new ReasoningCapabilityCache(undefined, undefined, heldListing);
  ctx.contextWindowCache = new ContextWindowCache(undefined, undefined, heldListing);
}

/**
 * Auth headers of the gateway serving `baseUrl`: a key-guarded server (Splash,
 * vLLM) declares its levels only to it.
 */
function probeHeadersFor(
  ctx: GuiRuntimeContext,
  store: AgentStore,
  baseUrl: string
): Record<string, string> | undefined {
  for (const gateway of [ctx.activeGateway, gatewayForRoleIn(ctx, store, "main")]) {
    if (gateway?.getEndpointUrl?.() !== baseUrl) continue;
    const headers = gateway.getProbeHeaders?.();
    if (headers && Object.keys(headers).length > 0) return headers;
  }
  return undefined;
}

/**
 * Live reasoning-capability discovery (the server's declared levels, else LM
 * Studio's native listing) and context-window discovery. They drive the
 * thinking picker, the capability-gated `reasoning_effort: "none"` wire signal
 * and the prompt budget cap.
 */
async function refreshServingProbes(ctx: GuiRuntimeContext): Promise<void> {
  try {
    // The settings provider feeds the model picker; the focused chat's pick
    // may run elsewhere — both answer thinking-capability lookups.
    const baseUrls = new Set(
      [
        getProviderConnectionInfo(ctx.settings).baseUrl,
        mainConnectionOf(ctx, ctx.store).baseUrl
      ].filter((url) => url.length > 0)
    );
    for (const baseUrl of baseUrls) {
      const headers = probeHeadersFor(ctx, ctx.store, baseUrl);
      await ctx.reasoningCapabilityCache.refresh(baseUrl, headers ? { headers } : {});
    }
    await refreshContextWindowMeter(ctx, ctx.store);
  } catch (err) {
    console.error("[gui-server] reasoning capability probe failed:", err);
  }
}

/**
 * How long a send waits for a model's declared levels; the fetch's own timeout,
 * so a hung server cannot hold a submit longer than one probe. The probe
 * finishes in the background and the next lookup (and the broadcast) sees it.
 * @provenance design
 */
const ENSURE_WAIT_MS = 4_000;

/**
 * The model's capability on the chat's endpoint, probing the server when the
 * cache does not know it yet (a model loaded after start, a server that was down
 * at start). The cache bounds repeats per model, so an undeclared model costs
 * no fetch per call.
 */
export async function ensureReasoningCapability(
  ctx: GuiRuntimeContext,
  store: AgentStore,
  modelId: string
): Promise<void> {
  const { baseUrl } = mainConnectionOf(ctx, store);
  if (!baseUrl || !modelId) return;
  const headers = probeHeadersFor(ctx, store, baseUrl);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      ctx.reasoningCapabilityCache.ensure(baseUrl, modelId, headers ? { headers } : {}),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, ENSURE_WAIT_MS);
        timer.unref?.();
      })
    ]);
  } catch (error) {
    noteSuppressedError("model-catalog-wiring.ensureReasoningCapability", error, "probe");
  } finally {
    clearTimeout(timer);
  }
}

/** The window probe and the declared thinking levels of the model about to run, in parallel. */
export async function prepareServingWithReasoning(
  ctx: GuiRuntimeContext,
  store: AgentStore,
  role: ModelRole,
  modelId: string,
  options?: { force?: boolean; provider?: string }
): Promise<void> {
  await Promise.all([
    prepareServingModel(ctx, store, role, modelId, options),
    role === "main" ? ensureReasoningCapability(ctx, store, modelId) : undefined
  ]);
}

/** Clients' sync lookup for the focused chat; a miss starts the probe whose result is broadcast. */
export function lookupReasoningCapability(
  ctx: GuiRuntimeContext,
  modelId: string
): ReasoningCapability | undefined {
  const { baseUrl } = mainConnectionOf(ctx, ctx.store);
  const known =
    ctx.reasoningCapabilityCache.get(modelId, baseUrl) ?? ctx.reasoningCapabilityCache.get(modelId);
  if (!known && probing.has(ctx)) void ensureReasoningCapability(ctx, ctx.store, modelId);
  return known;
}

/** Runtimes whose UI connected: a warm-pool runtime nobody uses probes nothing. */
const probing = new WeakSet<GuiRuntimeContext>();

/** The model list follows the settings provider's catalog; the focused chat's own model stays in it. */
function syncAvailableModels(ctx: GuiRuntimeContext): void {
  const cached = ctx.modelDiscovery.cachedCatalog();
  if (!cached) return;
  const next = Array.from(
    new Set([ctx.store.getState().activeModel, ...cached.models.map((model) => model.id)])
  ).filter((id) => id.length > 0);
  if (next.join("\n") === ctx.availableModels.join("\n")) return;
  ctx.availableModels = next;
}

/**
 * The checked models a live listing proves gone (the pickers hide them): from
 * the held listings only — no network — and never the focused chat's own pick.
 */
export function unavailableModelsFor(
  ctx: GuiRuntimeContext,
  settings: AppSettings = ctx.settings,
  store: AgentStore = ctx.store
): ProviderModelRef[] {
  const { activeProvider, activeModel } = store.getState();
  return unavailableEnabledModels({
    enabled: enabledModelsForPicker(settings),
    listedIds: (provider) => ctx.modelDiscovery.listedModelIds(provider),
    keep: { provider: activeProvider || settings.provider || "", model: activeModel }
  });
}

/** The chat picker's checked models by provider, as the Mac picker lists them (no keys, no URLs). */
export function modelChoicesFor(
  ctx: GuiRuntimeContext,
  settings: AppSettings = ctx.settings,
  store?: AgentStore
): ModelChoice[] {
  return choicesFor(ctx, settings, true, store);
}

/** The same choices without the serving facts (no gateway is built): what the live-model invariant needs. */
export function pickableChoicesFor(ctx: GuiRuntimeContext, settings: AppSettings): ModelChoice[] {
  return choicesFor(ctx, settings, false);
}

function choicesFor(
  ctx: GuiRuntimeContext,
  settings: AppSettings,
  withFacts: boolean,
  store?: AgentStore
): ModelChoice[] {
  const provider = (settings.provider ?? "").trim();
  const model = settings.defaultModel ?? "";
  const evidence = credentialEvidence(ctx, settings);
  return buildModelChoices({
    enabled: enabledModelsForPicker(settings),
    seed: provider && model ? { provider, model } : null,
    unavailable: unavailableModelsFor(ctx, settings, store),
    providerLabel: (id) => providerLabelOf(settings, id),
    paused: (id) => pauseOf(providerCredential(id, evidence)),
    ...(withFacts
      ? {
          facts: modelChoiceFactsResolver({
            endpointOf: (id) => ctx.roleGateways.gatewayForProvider(id).getEndpointUrl?.(),
            listingFor: (baseUrl) => ctx.modelDiscovery.listingFor(baseUrl),
            discoveredContextTokens: (baseUrl, model) => {
              const window = ctx.contextWindowCache.get(baseUrl, model);
              return window && isServedContextWindow(window) ? window.contextTokens : undefined;
            },
            descriptorOf: getServingModelDescriptor,
            learnedContextTokens: getLearnedProviderContextLimit
          })
        }
      : {})
  });
}

/** Providers of the checked models whose listing can prove an id gone; the rest are not worth a fetch. */
function providersToValidate(ctx: GuiRuntimeContext): string[] {
  const providers = enabledModelsForPicker(ctx.settings).map((entry) => entry.provider);
  // A provider the last run found unreachable has no enabled model to vouch for it,
  // yet its row must not keep reading "unreachable" once the server is back.
  const unreachable = ctx.modelDiscovery
    .statusRows()
    .filter((row) => row.state === "unreachable")
    .map((row) => row.provider);
  return [...new Set([...providers, ...unreachable])].filter(listingDecidesAvailability);
}

function liveWithModels(outcome: CatalogRefreshOutcome): boolean {
  return outcome.catalog?.source === "live" && outcome.catalog.models.length > 0;
}

/**
 * Returns the deferred startup probe, run when a UI client connects (preloaded
 * warm-pool runtimes otherwise hammer the provider with probes nobody asked
 * for): serve the cached catalog at once, revalidate it in the background only
 * when the catalog owner says it is due.
 */
export function wireModelCatalog(ctx: GuiRuntimeContext): () => void {
  // A catalog change re-broadcasts, and the broadcast's capability lookup
  // probes an unknown model itself (`lookupReasoningCapability`); a probe that
  // fills the cache reaches the clients the same way.
  ctx.modelDiscovery.onChange(() => {
    syncAvailableModels(ctx);
    ctx.ipcServer.broadcastState();
  });
  ctx.reasoningCapabilityCache.onChange(() => ctx.ipcServer.broadcastState());
  // A chat request turned away with 401/403 pauses the provider's models like a rejected listing.
  onProviderAuthRejected((provider) => ctx.modelDiscovery.noteAuthRejected(provider));
  // A plan sign-in, sign-out or expiry moves its models between pickable and paused.
  chatgptPlanSession().onChange(() => ctx.ipcServer.broadcastState());
  // A live listing is when a model may have been reloaded with another context
  // (LM Studio, Ollama): the window learned before it is dropped and re-read.
  ctx.modelDiscovery.onLiveListing((baseUrl) => {
    ctx.contextWindowCache.invalidate(baseUrl);
    void refreshContextWindowMeter(ctx, ctx.store);
  });
  const probe = (): void => {
    void refreshServingProbes(ctx);
  };
  return () => {
    probing.add(ctx);
    const { cached, revalidation } = ctx.modelDiscovery.startDefaultProvider({
      revalidate: ctx.settings.autoRefreshModels !== false
    });
    if (ctx.settings.autoRefreshModels !== false) {
      void ctx.modelDiscovery.revalidateProviders(providersToValidate(ctx));
    }
    if (cached) {
      syncAvailableModels(ctx);
      ctx.ipcServer.broadcastState();
    }
    if (!revalidation) {
      // Nothing to fetch: the cached catalog stands in for a listing, unless
      // the provider is known to be down (probing it is the storm to avoid).
      const defaultRow = ctx.modelDiscovery.statusRows().find((row) => row.isDefault);
      const reachable = defaultRow?.state !== "unreachable";
      if (cached && reachable) probe();
      return;
    }
    void revalidation
      .then((outcome) => {
        if (liveWithModels(outcome)) return refreshServingProbes(ctx);
        if (outcome.error) console.warn(`[gui-server] model catalog: ${outcome.error}`);
        return undefined;
      })
      .catch((error: unknown) => {
        noteSuppressedError("model-catalog-wiring.revalidation", error, "best-effort");
      });
  };
}
