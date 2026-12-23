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
import { providerServerRoot } from "../provider/provider-url-utils.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { resolveEndpointDialect } from "../provider/request-context-identity.js";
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

interface InflightProbe {
  promise: Promise<void>;
  /** The request went to the server (not to a held listing). */
  live: boolean;
}

/**
 * In-memory cache with TTL; tolerant to provider/base-url changes. A lookup for
 * a model the cache does not know (a model the server loaded after the first
 * probe, or a server that was down then) fetches `/models` from the server
 * itself — a held listing that lacks the model is no answer — at most once per
 * failure window per model, so an undeclared model costs no fetch per request.
 */
export class ReasoningCapabilityCache {
  private entries = new Map<string, ReasoningCapability>();
  private fetchedAt = new Map<string, number>();
  private lastAttemptAt = new Map<string, number>();
  private lastMissAt = new Map<string, number>();
  private inflight = new Map<string, InflightProbe>();
  private listeners = new Set<() => void>();
  private lastEndpoint: string | undefined;

  /** `listing`: where the `/v1/models` facts come from before a fetch is made. */
  constructor(
    private readonly ttlMs = 5 * 60_000,
    private readonly failureTtlMs = 30_000,
    private readonly listing?: ModelListingSource
  ) {}

  get(modelId: string, baseUrl?: string): ReasoningCapability | undefined {
    const endpoint = baseUrl ? resolveEndpointDialect(baseUrl) : this.lastEndpoint;
    return endpoint ? this.entries.get(`${endpoint}::${modelId}`) : undefined;
  }

  isFresh(baseUrl?: string): boolean {
    const endpoint = baseUrl ? resolveEndpointDialect(baseUrl) : this.lastEndpoint;
    if (!endpoint) return false;
    return Date.now() - (this.fetchedAt.get(endpoint) ?? 0) < this.ttlMs;
  }

  /** Called when a probe stored a capability that was new or different. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The model's capability, probing the server when the cache does not know it yet. */
  async ensure(
    baseUrl: string,
    modelId: string,
    options?: { fetchImpl?: FetchLike; headers?: Record<string, string> }
  ): Promise<ReasoningCapability | undefined> {
    await this.refresh(baseUrl, { ...options, modelId });
    return this.get(modelId, baseUrl);
  }

  /** `modelId`: the model the caller needs; unknown to the cache means a live fetch. */
  async refresh(
    baseUrl: string,
    options?: {
      fetchImpl?: FetchLike;
      force?: boolean;
      headers?: Record<string, string>;
      modelId?: string;
    }
  ): Promise<void> {
    const endpoint = resolveEndpointDialect(baseUrl);
    this.lastEndpoint = endpoint;
    const missKey =
      options?.modelId !== undefined && !this.entries.has(`${endpoint}::${options.modelId}`)
        ? `${endpoint}::${options.modelId}`
        : undefined;
    const live = options?.force === true || missKey !== undefined;
    const pending = this.inflight.get(endpoint);
    if (pending && (pending.live || !live)) return pending.promise;
    if (!options?.force) {
      const now = Date.now();
      const settled =
        missKey !== undefined
          ? now - (this.lastMissAt.get(missKey) ?? 0) < this.failureTtlMs
          : this.isFresh(baseUrl) ||
            now - (this.lastAttemptAt.get(endpoint) ?? 0) < this.failureTtlMs;
      if (settled) return;
    }
    if (pending) {
      await pending.promise;
      if (missKey !== undefined && this.entries.has(missKey)) return;
    }
    const promise = this.probe(endpoint, baseUrl, live, options);
    this.inflight.set(endpoint, { promise, live });
    if (missKey !== undefined) this.lastMissAt.set(missKey, Date.now());
    try {
      await promise;
    } finally {
      if (this.inflight.get(endpoint)?.promise === promise) this.inflight.delete(endpoint);
    }
  }

  private async probe(
    endpoint: string,
    baseUrl: string,
    live: boolean,
    options?: { fetchImpl?: FetchLike; headers?: Record<string, string>; modelId?: string }
  ): Promise<void> {
    this.lastAttemptAt.set(endpoint, Date.now());
    const discovered = await fetchReasoningCapabilities(baseUrl, {
      ...(options?.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      ...(options?.headers ? { headers: options.headers } : {}),
      ...(options?.modelId ? { modelId: options.modelId } : {}),
      // A live probe wants the server's current answer, not a held listing.
      ...(this.listing && !live ? { listing: this.listing } : {})
    });
    if (discovered.size === 0) return;
    let changed = false;
    for (const [modelId, capability] of discovered) {
      const key = `${endpoint}::${modelId}`;
      if (JSON.stringify(this.entries.get(key)) !== JSON.stringify(capability)) changed = true;
      this.entries.set(key, capability);
    }
    this.fetchedAt.set(endpoint, Date.now());
    if (!changed) return;
    for (const listener of this.listeners) {
      try {
        listener();
      } catch (error) {
        noteSuppressedError("ReasoningCapabilityCache.onChange", error, "best-effort");
      }
    }
  }
}
