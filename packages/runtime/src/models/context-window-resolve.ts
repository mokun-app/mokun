import { DEFAULT_MAX_CONTEXT_TOKENS } from "@mokun/core";
import { servesAsLocalStack, type DiscoveredContextWindow } from "./context-window-discovery.js";
import { MIN_CREDIBLE_CONTEXT_TOKENS } from "./serving-metadata-probe.js";
import { declaredModelOverride } from "./model-identity.js";
import { resolveServingModelRuntimeProfile } from "./model-runtime-profile.js";

export interface ResolveContextWindowOptions {
  /** Session provider URL — discovery and local-vs-hosted clamp key off this. */
  providerUrl?: string;
  provider?: string;
  modelId?: string;
  /**
   * Serving-profile window (endpoint declaration, models.dev or catalog row)
   * when hosted discovery reports none.
   */
  profileMaxContextTokens?: number;
  /** The hosted provider's cap on the prompt itself (models.dev `limit.input`); see {@link promptWindowTokens}. */
  profileMaxInputTokens?: number;
  /** The user's per-model window (`declaredModelOverride`); beats the settings and catalogs. */
  declaredContextTokens?: number;
}

/** Options bag for {@link resolveContextWindow} from the live session provider. */
export function contextWindowResolveOptions(input: {
  providerUrl?: string;
  provider?: string;
  modelId?: string;
}): ResolveContextWindowOptions {
  const opts: ResolveContextWindowOptions = {};
  if (input.providerUrl) opts.providerUrl = input.providerUrl;
  if (input.provider) opts.provider = input.provider;
  if (input.modelId) {
    opts.modelId = input.modelId;
    const declared = declaredModelOverride(input.modelId, input.provider)?.contextTokens;
    if (declared) opts.declaredContextTokens = declared;
    // The serving profile, not the bare catalog: a hosted model no open-weight
    // row knows still carries its models.dev window.
    const profile = resolveServingModelRuntimeProfile(input.modelId, {
      ...(input.provider ? { provider: input.provider } : {}),
      ...(input.providerUrl ? { endpointUrl: input.providerUrl } : {})
    });
    opts.profileMaxContextTokens = profile.maxContextTokens;
    if (profile.maxInputTokens) opts.profileMaxInputTokens = profile.maxInputTokens;
  }
  return opts;
}

/**
 * Where a resolved window came from. `assumed` means nothing reported it — the
 * server did not answer (or not with a window) and no catalog row knows the
 * model — so the number is a conservative guess the user should confirm.
 * Clients mark the context meter for it; this is the only owner of the call.
 */
export type ContextWindowSource = "discovered" | "profile" | "manual" | "assumed";

export interface ResolvedContextWindow {
  tokens: number;
  source: ContextWindowSource;
  /**
   * Set only when the provider caps the prompt below the window (window =
   * input + output). `tokens` stays the window — the context meter and the
   * completion budget read it — while prompt planning reads
   * {@link promptWindowTokens}.
   */
  promptCeilingTokens?: number;
}

/** The part of the resolved window a prompt may fill. */
export function promptWindowTokens(window: ResolvedContextWindow): number {
  return window.promptCeilingTokens ?? window.tokens;
}

/**
 * Resolve the effective server window, with an explicit manual mode escape hatch.
 *
 * When `autoDetect` is on (default) the discovered window IS the budget — the
 * server can only serve what it allocated. Before discovery has completed
 * (`discovered` is undefined):
 * - **Local loopback** still clamps to `DEFAULT_MAX_CONTEXT_TOKENS` (KV-Audit:
 *   do not overshoot llama.cpp n_ctx).
 * - **Hosted** must not pretend 65 536 is n_ctx. Use the profile window (catalog
 *   row or models.dev) whatever the setting says; the configured budget only
 *   when no catalog knows the model.
 * Manual mode (`autoDetect=false`) returns the configured value unchanged.
 */
export function resolveContextWindow(
  configuredTokens: number,
  discovered: DiscoveredContextWindow | undefined,
  autoDetect = true,
  options?: ResolveContextWindowOptions
): ResolvedContextWindow {
  return withPromptCeiling(
    resolveContextWindowTokens(configuredTokens, discovered, autoDetect, options),
    autoDetect,
    options
  );
}

/**
 * A hosted provider's input cap bounds the prompt, not the window. A local
 * stack's loaded window is authoritative, and the manual escape hatch is
 * returned unchanged.
 */
function withPromptCeiling(
  window: ResolvedContextWindow,
  autoDetect: boolean,
  options: ResolveContextWindowOptions | undefined
): ResolvedContextWindow {
  const cap = options?.profileMaxInputTokens;
  const url = options?.providerUrl?.trim() ?? "";
  if (!cap || !Number.isFinite(cap) || cap >= window.tokens) return window;
  if (url.length === 0 || servesAsLocalStack(url, options?.provider)) return window;
  if (!autoDetect && !options?.declaredContextTokens) return window;
  return { ...window, promptCeilingTokens: Math.floor(cap) };
}

function resolveContextWindowTokens(
  configuredTokens: number,
  discovered: DiscoveredContextWindow | undefined,
  autoDetect: boolean,
  options: ResolveContextWindowOptions | undefined
): ResolvedContextWindow {
  // A per-model declaration is the user's answer for this model; a smaller
  // window the server actually loaded still caps it.
  const declared = options?.declaredContextTokens;
  if (declared) {
    const served = autoDetect ? discovered?.contextTokens : undefined;
    return { tokens: served ? Math.min(declared, served) : declared, source: "manual" };
  }
  if (!autoDetect) return { tokens: configuredTokens, source: "manual" };
  if (discovered) return { tokens: discovered.contextTokens, source: "discovered" };
  const url = options?.providerUrl?.trim() ?? "";
  if (url.length === 0 || servesAsLocalStack(url, options?.provider)) {
    // Discovery pending: cap at the conservative default so an oversized
    // setting does not overshoot the actual slot (measured: 106496 > 104192
    // → compaction slept until 102k, 2k above the real budget).
    return { tokens: Math.min(configuredTokens, DEFAULT_MAX_CONTEXT_TOKENS), source: "assumed" };
  }
  // Catalog evidence is the window, like a discovered one: in automatic mode
  // the global setting is a fixed limit the user turned off, and it is sized
  // for whatever local server they last tuned it to.
  const profile = options?.profileMaxContextTokens;
  if (
    typeof profile === "number" &&
    Number.isFinite(profile) &&
    profile >= MIN_CREDIBLE_CONTEXT_TOKENS &&
    // An unknown model's profile IS the default — that is not catalog evidence.
    Math.floor(profile) !== DEFAULT_MAX_CONTEXT_TOKENS
  ) {
    return { tokens: Math.floor(profile), source: "profile" };
  }
  return { tokens: configuredTokens, source: "assumed" };
}
