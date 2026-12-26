/**
 * Live reasoning-capability discovery: levels a server DECLARES on its
 * OpenAI-compatible `/v1/models` (Splash: `reasoning_efforts`,
 * `default_reasoning_effort`, `reasoning_effort_aliases` — the levels the
 * model's template really tells apart), else LM Studio's native listing, else
 * what the chat template a local server serves implies (`template-reasoning-probe.ts`).
 *
 * LM Studio 0.4.8+ exposes per-model reasoning capability on its native REST
 * endpoint (`/api/v1/models`), e.g.:
 *   "capabilities": { "reasoning": { "allowed_options": ["off","on"], "default": "on" } }
 *
 * The OpenAI-compatible `/v1` surface does NOT carry this, so we probe the
 * native endpoint derived from the configured base URL. Used to (a) drive the
 * thinking picker UI and (b) decide whether it is safe to send
 * `reasoning_effort: "none"` to disable thinking on the wire (vs. relying only
 * on the assistant-prefill workaround). Any failure (non-LM-Studio provider,
 * older build, network error) yields an empty map and callers fall back to the
 * static family heuristics — for endpoints that expose neither a declaration
 * nor a template (hosted APIs, vLLM, Ollama).
 */
import { providerServerRoot } from "./provider-url-utils.js";
import type { ModelListingSource } from "./model-listing-facts.js";
import {
  describedByGateway,
  recordServedReasoningCapability,
  servedReasoningCapability
} from "./serving-model-registry.js";
import { servesAsLocalStack } from "./context-window-discovery.js";
import {
  createProbe,
  lmStudioNativeCatalogs,
  probeJson,
  resolveFetch,
  type FetchLike,
  type ProbeHeaders
} from "./serving-metadata-probe.js";
import { fetchTemplateReasoning } from "./template-reasoning-probe.js";
import { trimTrailing } from "../utils/char-trim.js";

export interface ReasoningCapability {
  /**
   * `declared`: the server's own `/v1/models` level list; `lmstudio`: its
   * native REST listing; `template`: probed from the chat template it serves.
   */
  source: "lmstudio" | "declared" | "template";
  /** allowed_options includes a disabled option ("off"/"none"). */
  canDisable: boolean;
  /** Reasoning is always on (default on, no disable option). */
  alwaysOn: boolean;
  /** allowed_options exposes graded effort levels (low/medium/high/…). */
  supportsEffortLevels: boolean;
  /** Wire value to disable thinking, when supported (LM Studio rejects "off"). */
  disableEffort?: "none" | "minimal";
  /** Raw provider options (lowercased) — drives the thinking-level picker. */
  allowedOptions: string[];
  /** The level a request without `reasoning_effort` gets, when the server says so. */
  defaultOption?: string;
  /** Other effort values the server accepts and what it serves them as (`high` → `xhigh`). */
  aliases?: Record<string, string>;
  /**
   * Source `template`: per level id, the template variables that select it —
   * sent as `chat_template_kwargs` instead of any family table's.
   */
  templateKwargs?: Record<string, Record<string, unknown>>;
}

const GRADED_EFFORTS = new Set(["minimal", "low", "medium", "high", "xhigh", "max"]);

function lowerStrings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((o): o is string => typeof o === "string").map((o) => o.trim().toLowerCase())
    : [];
}

/**
 * Levels a server declares for one `/v1/models` entry (`reasoning_efforts`,
 * in the server's order). Only these values behave differently; aliases name
 * what other accepted values are served as.
 */
export function parseDeclaredReasoningLevels(entry: unknown): ReasoningCapability | undefined {
  if (!entry || typeof entry !== "object") return undefined;
  const e = entry as {
    reasoning_efforts?: unknown;
    default_reasoning_effort?: unknown;
    reasoning_effort_aliases?: unknown;
  };
  const levels = [...new Set(lowerStrings(e.reasoning_efforts).filter(Boolean))];
  if (levels.length === 0) return undefined;
  const canDisable = levels.includes("none") || levels.includes("off");
  const declaredDefault =
    typeof e.default_reasoning_effort === "string"
      ? e.default_reasoning_effort.trim().toLowerCase()
      : undefined;
  const aliases: Record<string, string> = {};
  if (e.reasoning_effort_aliases && typeof e.reasoning_effort_aliases === "object") {
    for (const [from, to] of Object.entries(
      e.reasoning_effort_aliases as Record<string, unknown>
    )) {
      if (typeof to === "string" && levels.includes(to.toLowerCase())) {
        aliases[from.toLowerCase()] = to.toLowerCase();
      }
    }
  }
  return {
    source: "declared",
    canDisable,
    alwaysOn: !canDisable,
    supportsEffortLevels: levels.filter((level) => GRADED_EFFORTS.has(level)).length > 1,
    allowedOptions: levels,
    ...(canDisable ? { disableEffort: "none" as const } : {}),
    ...(declaredDefault && levels.includes(declaredDefault)
      ? { defaultOption: declaredDefault }
      : {}),
    ...(Object.keys(aliases).length > 0 ? { aliases } : {})
  };
}

interface RawReasoning {
  allowed_options?: unknown;
  default?: unknown;
}

export function parseReasoningCapability(raw: unknown): ReasoningCapability | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const reasoning = (raw as { reasoning?: RawReasoning }).reasoning;
  if (!reasoning || typeof reasoning !== "object") return undefined;
  const options = Array.isArray(reasoning.allowed_options)
    ? reasoning.allowed_options
        .filter((o): o is string => typeof o === "string")
        .map((o) => o.toLowerCase())
    : [];
  if (options.length === 0) return undefined;

  const hasOff = options.includes("off") || options.includes("none");
  const effortLevels = options.filter((o) => o === "low" || o === "medium" || o === "high");

  return {
    source: "lmstudio",
    canDisable: hasOff,
    alwaysOn: !hasOff,
    supportsEffortLevels: effortLevels.length > 0,
    allowedOptions: options,
    // LM Studio rejects the literal "off" on /v1/chat/completions; "none" is the
    // accepted disable value.
    ...(hasOff ? { disableEffort: "none" as const } : {})
  };
}

export async function fetchLmStudioReasoningCapabilities(
  baseUrl: string,
  options?: { fetchImpl?: FetchLike; timeoutMs?: number; headers?: ProbeHeaders }
): Promise<Map<string, ReasoningCapability>> {
  const result = new Map<string, ReasoningCapability>();
  const fetchImpl = resolveFetch(options?.fetchImpl);
  if (!fetchImpl) return result;
  const probe = createProbe(fetchImpl, {
    ...(options?.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    ...(options?.headers ? { headers: options.headers } : {})
  });
  const root = providerServerRoot(baseUrl);

  for await (const raw of lmStudioNativeCatalogs(probe, root)) {
    const body = raw as { data?: unknown[]; models?: unknown[] } | null;
    if (!body) continue;
    const entries = Array.isArray(body.models)
      ? body.models
      : Array.isArray(body.data)
        ? body.data
        : [];
    for (const entry of entries) {
      if (!entry || typeof entry !== "object") continue;
      const e = entry as { key?: unknown; id?: unknown; capabilities?: unknown };
      const id = typeof e.key === "string" ? e.key : typeof e.id === "string" ? e.id : undefined;
      if (!id) continue;
      const capability = parseReasoningCapability(e.capabilities);
      if (capability) result.set(id, capability);
    }
    if (result.size > 0) return result;
  }

  return result;
}

function declaredLevelsOf(entries: readonly unknown[]): Map<string, ReasoningCapability> {
  const result = new Map<string, ReasoningCapability>();
  for (const entry of entries) {
    const id = (entry as { id?: unknown } | null)?.id;
    if (typeof id !== "string") continue;
    const capability = parseDeclaredReasoningLevels(entry);
    if (capability) result.set(id, capability);
  }
  return result;
}

/**
 * Declared levels from the server's own `/v1/models`: the listing the catalog
 * owner holds for this endpoint (`listing`), else one fetch. The fetch carries
 * the gateway's auth headers (a key-guarded Splash answers 401 anonymously);
 * the URL is derived from the endpoint itself, so the key never leaves its origin.
 */
export async function fetchDeclaredReasoningLevels(
  baseUrl: string,
  options?: {
    fetchImpl?: FetchLike;
    timeoutMs?: number;
    headers?: Record<string, string>;
    listing?: ModelListingSource;
  }
): Promise<Map<string, ReasoningCapability>> {
  const listed = options?.listing?.(baseUrl);
  if (listed) return declaredLevelsOf(listed);
  const fetchImpl = resolveFetch(options?.fetchImpl);
  if (!fetchImpl) return new Map();
  const probe = createProbe(fetchImpl, {
    ...(options?.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    ...(options?.headers ? { headers: options.headers } : {})
  });
  const body = (await probeJson(probe, `${trimTrailing(baseUrl, "/")}/models`)) as
    { data?: unknown[] } | undefined;
  const data = body?.data;
  return declaredLevelsOf(Array.isArray(data) ? data : []);
}

/**
 * Declared levels win; LM Studio's native listing is next; a local server's
 * chat template is last; none = static heuristics. `modelId`: the model a
 * template probe asks a router-mode server for.
 */
export async function fetchReasoningCapabilities(
  baseUrl: string,
  options?: {
    fetchImpl?: FetchLike;
    headers?: Record<string, string>;
    listing?: ModelListingSource;
    modelId?: string;
  }
): Promise<Map<string, ReasoningCapability>> {
  if (await describedByGateway(baseUrl, options?.modelId)) {
    const known = options?.modelId && servedReasoningCapability(baseUrl, options.modelId);
    return new Map(known ? [[options.modelId!, known]] : []);
  }
  const discovered = await discoverReasoningCapabilities(baseUrl, options);
  // What the picker offers from this answer, the wire may send.
  for (const [modelId, capability] of discovered) {
    recordServedReasoningCapability(baseUrl, modelId, capability);
  }
  return discovered;
}

async function discoverReasoningCapabilities(
  baseUrl: string,
  options?: {
    fetchImpl?: FetchLike;
    headers?: Record<string, string>;
    listing?: ModelListingSource;
    modelId?: string;
  }
): Promise<Map<string, ReasoningCapability>> {
  const declared = await fetchDeclaredReasoningLevels(baseUrl, options);
  if (declared.size > 0) return declared;
  const native = await fetchLmStudioReasoningCapabilities(baseUrl, {
    ...(options?.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    ...(options?.headers ? { headers: options.headers } : {})
  });
  if (native.size > 0 || !servesAsLocalStack(baseUrl)) return native;
  const fetchImpl = resolveFetch(options?.fetchImpl);
  if (!fetchImpl) return native;
  return fetchTemplateReasoning(baseUrl, {
    fetchImpl,
    ...(options?.modelId ? { modelId: options.modelId } : {}),
    ...(options?.headers ? { headers: options.headers } : {})
  });
}
