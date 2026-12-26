// The context window a chat's serving stack has: its discovery, the meter and the prompt budget.
import {
  type ServingHost,
  servingGatewayIn,
  servingConnectionOf,
  mainPickOf,
  gatewayForRoleIn,
  mainConnectionOf
} from "./session-model-pick.js";
import { DEFAULT_MAX_CONTEXT_TOKENS } from "@mokun/core";
import type { AgentStore } from "../store/agent-store.js";
import type { ModelRole } from "../../models/types.js";
import {
  type ResolvedContextWindow,
  resolveContextWindow,
  contextWindowResolveOptions,
  promptWindowTokens
} from "../../models/context-window-resolve.js";
import { isSelfHostedProviderUrl } from "../../models/provider-url-utils.js";
import { primeModelsDevModel, modelsDevNeedsPriming } from "../../models/models-dev-catalog.js";
import type { ProviderGateway } from "../../models/provider-types.js";
import type { ProbeHeaders } from "../../models/serving-metadata-probe.js";
import { getObservedServedModel } from "../../models/serving-model-registry.js";
import type { MainModelPick } from "../../models/role-provider-policy.js";

export function configuredPromptTokens(ctx: ServingHost): number {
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
