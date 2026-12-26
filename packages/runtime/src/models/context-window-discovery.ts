/**
 * Live context-window discovery for local serving stacks.
 *
 * The prompt budget comes from a setting plus the model profile. When the
 * setting overshoots what the server actually loaded, the mismatch would be
 * discovered the expensive way: a request went out, the server rejected it, and
 * `prompt-compaction-policy` scraped `n_ctx` out of the 400 body. Every stack
 * Mokun targets publishes the real number up front:
 *
 *  - LM Studio native REST (`/api/v0/models`, `/api/v1/models`) reports
 *    `max_context_length` and — for loaded models — `loaded_context_length`.
 *    The loaded value is authoritative: a 262k-capable model served with a 32k
 *    context has a 32k window, whatever the model card says.
 *  - llama-server (`/props`) reports `n_ctx` (the `--ctx-size` it booted with),
 *    either top level or under `default_generation_settings`.
 *  - vLLM / OpenAI-compatible servers may report `max_model_len`,
 *    `context_length`, `max_context_length` or `context_window` from `/v1/models`.
 *  - Ollama reports model context metadata from `/api/show`.
 *
 * Probes carry the auth headers of the gateway that serves the endpoint
 * (`ProviderGateway.getProbeHeaders`): a server that guards every route behind
 * its API key (vLLM `--api-key`, LM Studio auth, proxies) otherwise answers 401
 * and the window silently falls back to the default. Every probed URL is
 * derived from the endpoint's own root, so the key never leaves its origin.
 *
 * Hosted URLs only probe `/v1/models` (never llama.cpp `/props` or LM Studio
 * native routes). If that probe reports nothing, a window an authenticated
 * gateway listing recorded (Gemini `inputTokenLimit`, Anthropic
 * `max_input_tokens`) is used; failing that, do not clamp to the llama.cpp
 * 65_536 floor — use the serving profile's window (catalog row or models.dev
 * evidence).
 *
 * Automatic mode treats the discovered loaded value as authoritative. Manual
 * mode bypasses discovery and uses the user's explicit setting as an escape
 * hatch for stacks whose metadata is unavailable or wrong.
 */

import { DEFAULT_MAX_CONTEXT_TOKENS } from "@mokun/core";
import {
  isLocalServingProviderUrl,
  isSelfHostedProviderUrl,
  providerServerRoot
} from "./provider-url-utils.js";
import { listingBody, type ModelListingSource } from "./model-listing-facts.js";
import {
  parseOpenAIModelServingCatalog,
  type ServingModelDescriptor
} from "./serving-model-discovery.js";
import {
  parseLlamaCppServingProps,
  parseLmStudioServingModels,
  parseOllamaServingShow
} from "./local-serving-model-discovery.js";
import {
  describedByGateway,
  getServingModelDescriptor,
  recordServingModelDescriptor
} from "./serving-model-registry.js";
import {
  createProbe,
  credibleTokens,
  lmStudioNativeCatalogs,
  probeJson,
  resolveFetch,
  type FetchLike,
  type ProbeHeaders
} from "./serving-metadata-probe.js";
import { trimTrailing } from "../utils/char-trim.js";

/** Re-exported so context consumers import the budget default from one place. */
export { DEFAULT_MAX_CONTEXT_TOKENS };

export interface DiscoveredContextWindow {
  /** Usable context tokens the server reports. */
  contextTokens: number;
  source:
    | "lmstudio-loaded"
    | "lmstudio-max"
    | "llama-cpp-props"
    | "provider-model"
    | "ollama-loaded"
    | "ollama-model"
    /**
     * Ollama has not loaded the model yet. Provisional: `/api/ps` replaces it
     * once the model is loaded ({@link isProvisionalContextWindow}).
     */
    | "ollama-planned";
}

/**
 * A llama.cpp server answers for its one loaded model whatever name a request
 * carries, so its sole listing entry (recognized by the loaded window
 * `meta.n_ctx`) describes the configured model too. Any other single-model
 * listing describes a different model when the ids differ.
 */
function servesAnyModelName(entry: unknown): boolean {
  const meta = (entry as { meta?: { n_ctx?: unknown } } | null)?.meta;
  return credibleTokens(meta?.n_ctx) !== undefined;
}

/** Extract model context metadata from OpenAI-compatible / v1/models payloads. */
export function parseProviderModelContextWindow(
  body: unknown,
  modelId: string
): DiscoveredContextWindow | undefined {
  if (!body || typeof body !== "object") return undefined;
  const entries = Array.isArray(body)
    ? body
    : Array.isArray((body as { data?: unknown }).data)
      ? (body as { data: unknown[] }).data
      : [];
  const model: unknown =
    entries.find((entry) => {
      if (!entry || typeof entry !== "object") return false;
      const row = entry as { id?: unknown; key?: unknown; name?: unknown; aliases?: unknown };
      const aliases = Array.isArray(row.aliases)
        ? row.aliases.filter((value): value is string => typeof value === "string")
        : [];
      return [row.id, row.key, row.name, ...aliases].some((value) => value === modelId);
    }) ?? (entries.length === 1 && servesAnyModelName(entries[0]) ? entries[0] : undefined);
  if (!model || typeof model !== "object") return undefined;
  const row = model as {
    max_model_len?: unknown;
    context_length?: unknown;
    max_context_length?: unknown;
    context_window?: unknown;
    context_size?: unknown;
    top_provider?: { context_length?: unknown };
    model_info?: Record<string, unknown>;
    meta?: Record<string, unknown>;
  };
  // vLLM `max_model_len`, OpenRouter / Together / Eden AI / SambaNova
  // `context_length`, Mistral `max_context_length`, Groq `context_window`,
  // Novita `context_size`.
  const listed = [
    row.max_model_len,
    row.context_length,
    row.max_context_length,
    row.context_window,
    row.context_size
  ]
    .map(credibleTokens)
    .find((value): value is number => value !== undefined);
  // OpenRouter: `context_length` is the largest window any upstream host
  // serves; `top_provider` is the host requests route to by default.
  const topProvider = credibleTokens(row.top_provider?.context_length);
  const direct =
    listed !== undefined && topProvider !== undefined ? Math.min(listed, topProvider) : listed;
  if (direct !== undefined) return { contextTokens: direct, source: "provider-model" };
  // llama.cpp /v1/models: loaded window is `meta.n_ctx`. Never use
  // `n_ctx_train` — that is the architecture maximum, not what was allocated.
  const meta = row.meta && typeof row.meta === "object" ? row.meta : {};
  const loaded = credibleTokens(meta.n_ctx);
  if (loaded !== undefined) return { contextTokens: loaded, source: "provider-model" };
  const modelInfo = row.model_info ?? {};
  const key = Object.keys(modelInfo).find(
    (name) => name === "context_length" || name.endsWith(".context_length")
  );
  const inferred = key ? credibleTokens(modelInfo[key]) : undefined;
  return inferred === undefined ? undefined : { contextTokens: inferred, source: "provider-model" };
}

/**
 * Extract the context Ollama actually LOADED a model with, from `/api/ps`.
 * `/api/show` only reports the architecture maximum; the runner may use far
 * less (OLLAMA_CONTEXT_LENGTH / its default) and truncates the prompt silently.
 */
export function parseOllamaLoadedContextWindow(
  body: unknown,
  modelId: string
): DiscoveredContextWindow | undefined {
  const models = (body as { models?: unknown } | undefined)?.models;
  if (!Array.isArray(models)) return undefined;
  const wanted = modelId.trim().toLowerCase();
  const withoutTag = (name: string) => name.replace(/:latest$/, "");
  for (const entry of models) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const names = [record.name, record.model]
      .filter((value): value is string => typeof value === "string")
      .map((value) => value.toLowerCase());
    if (!names.some((name) => name === wanted || withoutTag(name) === withoutTag(wanted))) continue;
    const context = credibleTokens(record.context_length);
    return context === undefined ? undefined : { contextTokens: context, source: "ollama-loaded" };
  }
  return undefined;
}

/**
 * The `num_ctx` a model's Modelfile pins (`/api/show` `parameters`), which
 * Ollama loads it with instead of its automatic default.
 */
export function parseOllamaModelfileNumCtx(body: unknown): number | undefined {
  const parameters = (body as { parameters?: unknown } | undefined)?.parameters;
  if (typeof parameters !== "string") return undefined;
  const line = parameters.split("\n").find((row) => /^\s*num_ctx\s/.test(row));
  return line ? credibleTokens(line.trim().split(/\s+/)[1]) : undefined;
}

function recordDescriptor(
  baseUrl: string,
  descriptor: ServingModelDescriptor | undefined
): ServingModelDescriptor | undefined {
  if (descriptor) recordServingModelDescriptor(baseUrl, descriptor);
  return descriptor;
}

function descriptorContext(
  descriptor: ServingModelDescriptor | undefined,
  source: DiscoveredContextWindow["source"]
): DiscoveredContextWindow | undefined {
  const contextTokens = descriptor?.contextTokens.value;
  return contextTokens === undefined ? undefined : { contextTokens, source };
}

/**
 * Whether the endpoint is a stack the user runs (loopback, LAN, tailnet,
 * `.local`) rather than a hosted API. Discovery probes native routes on it and
 * resolve clamps to the conservative default before discovery answers; both
 * must agree, and a public host never receives the native probes.
 */
export function servesAsLocalStack(baseUrl: string, provider?: string): boolean {
  return isLocalServingProviderUrl(baseUrl, provider) || isSelfHostedProviderUrl(baseUrl);
}

/**
 * Probe the serving stack for the context window behind `modelId`.
 * Local stacks (LM Studio / llama.cpp / Ollama, also on a LAN or tailnet host)
 * also get native `/props` and `/api/v0/models`. Hosted OpenAI-compat only
 * probes `/v1/models` on the session URL — never leftover localhost llama.cpp
 * shapes.
 */
export async function fetchContextWindow(
  baseUrl: string,
  modelId: string,
  options?: {
    fetchImpl?: FetchLike;
    timeoutMs?: number;
    headers?: ProbeHeaders;
    listing?: ModelListingSource;
    provider?: string;
  }
): Promise<DiscoveredContextWindow | undefined> {
  const fetchImpl = resolveFetch(options?.fetchImpl);
  if (!fetchImpl || !baseUrl || !modelId) return undefined;
  if (await describedByGateway(baseUrl, modelId)) {
    return descriptorContext(getServingModelDescriptor(baseUrl, modelId), "llama-cpp-props");
  }
  const probe = createProbe(fetchImpl, {
    ...(options?.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    ...(options?.headers ? { headers: options.headers } : {})
  });
  const root = providerServerRoot(baseUrl);
  const local = servesAsLocalStack(baseUrl, options?.provider);

  if (local) {
    for await (const body of lmStudioNativeCatalogs(probe, root)) {
      const descriptor = recordDescriptor(baseUrl, parseLmStudioServingModels(body, modelId));
      const parsed = descriptorContext(
        descriptor,
        descriptor?.loaded?.value === true ? "lmstudio-loaded" : "lmstudio-max"
      );
      if (parsed) return parsed;
    }
  }

  let providerContext: DiscoveredContextWindow | undefined;
  const ownModelsUrl = `${trimTrailing(baseUrl, "/")}/models`;
  const held = listingBody(options?.listing, baseUrl, modelId);
  for (const url of new Set([`${root}/v1/models`, `${root}/models`, ownModelsUrl])) {
    const body = held && url === ownModelsUrl ? held : await probeJson(probe, url);
    if (body === undefined) continue;
    recordDescriptor(baseUrl, parseOpenAIModelServingCatalog(body, modelId));
    const parsed = parseProviderModelContextWindow(body, modelId);
    if (parsed) {
      if (!local) return parsed;
      providerContext = parsed;
      break;
    }
  }

  // An authenticated listing the gateway already observed (Gemini's needs the
  // API key this unauthenticated probe does not carry) is the hosted fallback.
  if (!local)
    return descriptorContext(getServingModelDescriptor(baseUrl, modelId), "provider-model");

  const props = await probeJson(probe, `${root}/props`);
  if (props !== undefined) {
    const descriptor = recordDescriptor(baseUrl, parseLlamaCppServingProps(props, modelId));
    const parsed = descriptorContext(descriptor, "llama-cpp-props");
    if (parsed) return parsed;
  }

  const loaded = await probeJson(probe, `${root}/api/ps`);
  const loadedContext =
    loaded !== undefined ? parseOllamaLoadedContextWindow(loaded, modelId) : undefined;
  if (loadedContext) return loadedContext;

  const ollama = await probeJson(probe, `${root}/api/show`, {
    method: "POST",
    body: JSON.stringify({ name: modelId })
  });
  if (ollama !== undefined) {
    const descriptor = recordDescriptor(baseUrl, parseOllamaServingShow(ollama, modelId));
    const parsed = descriptorContext(descriptor, "ollama-model");
    if (parsed) return planOllamaContextBeforeLoad(parsed, parseOllamaModelfileNumCtx(ollama));
  }
  return providerContext;
}

/**
 * Before Ollama loads a model its window is not readable (the automatic tier
 * is 4k / 32k / 256k by VRAM and `OLLAMA_CONTEXT_LENGTH` is server-side), so
 * plan the Modelfile's `num_ctx` when it pins one, else the conservative
 * default, never above the architecture maximum; a server that grants less is
 * corrected from `/api/ps` after the first answer.
 */
function planOllamaContextBeforeLoad(
  architectureMax: DiscoveredContextWindow,
  modelfileNumCtx: number | undefined
): DiscoveredContextWindow {
  return {
    contextTokens: Math.min(
      architectureMax.contextTokens,
      modelfileNumCtx ?? DEFAULT_MAX_CONTEXT_TOKENS
    ),
    source: "ollama-planned"
  };
}

/** A plan the server has not confirmed: a cache re-probes it on every use. */
export function isProvisionalContextWindow(window: DiscoveredContextWindow): boolean {
  return window.source === "ollama-planned";
}

/**
 * Apply a discovered ceiling to a configured budget.
 *
 * Only ever narrows. A user who deliberately set a small budget keeps it; a
 * user whose setting exceeds what the server loaded stops overflowing.
 */
export function applyDiscoveredContextCeiling(
  configuredTokens: number,
  discovered: DiscoveredContextWindow | undefined
): number {
  if (!discovered) return configuredTokens;
  return Math.min(configuredTokens, discovered.contextTokens);
}

/** The window the server actually serves, as opposed to a model's architecture maximum or a plan. */
export function isServedContextWindow(window: DiscoveredContextWindow): boolean {
  return (
    window.source === "lmstudio-loaded" ||
    window.source === "ollama-loaded" ||
    window.source === "llama-cpp-props" ||
    window.source === "provider-model"
  );
}
