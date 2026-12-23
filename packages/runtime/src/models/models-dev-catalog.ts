/**
 * Small, fail-open client for the public models.dev catalog.
 *
 * The catalog is reference metadata only. Callers must keep live serving
 * evidence (for example the provider's current context window) authoritative.
 */
import { asNonEmptyString, asRecord } from "../utils/unknown-record.js";
import { modelIdentityTargets } from "./model-identity.js";
import bundledSnapshot from "./models-dev-snapshot.json" with { type: "json" };
import { noteSuppressedError } from "../utils/unknown-error.js";

export interface ModelsDevCapabilities {
  tool_call?: boolean;
  attachment?: boolean;
  vision?: boolean;
  reasoning?: boolean;
  structured_output?: boolean;
  temperature?: boolean;
}

export interface ModelsDevModalities {
  input?: string[];
  output?: string[];
}

export interface ModelsDevLimits {
  context?: number;
  input?: number;
  output?: number;
}

/** models.dev list prices, USD per 1M tokens. */
export interface ModelsDevCost {
  input?: number;
  output?: number;
  cacheRead?: number;
  cacheWrite?: number;
}

export interface ModelsDevModel {
  /** Canonical, provider-neutral model id when the record declares base_model. */
  canonicalId: string;
  /** Exact model id used by the provider catalog entry. */
  modelId: string;
  providerId?: string;
  name?: string;
  family?: string;
  capabilities: ModelsDevCapabilities;
  modalities: ModelsDevModalities;
  limits: ModelsDevLimits;
  /** List prices when the record has them (estimates only — `usage-cost-estimate.ts`). */
  cost?: ModelsDevCost;
  source: "models.dev";
}

export interface ModelsDevCatalogOptions {
  url?: string;
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>;
  ttlMs?: number;
  timeoutMs?: number;
  now?: () => number;
  /** Turns another models.dev file into the provider map this parser reads. */
  adaptBody?: (body: unknown) => unknown;
}

const DEFAULT_URL = "https://models.dev/api.json";
const DEFAULT_TTL_MS = 6 * 60 * 60 * 1_000;
const DEFAULT_TIMEOUT_MS = 2_500;
const FAILURE_RETRY_MS = 30_000;
const MAX_URL_LENGTH = 2_048; // @provenance cap

type Row = Record<string, unknown>;
type CatalogSnapshot = { body: unknown; expiresAt: number };
type CacheEntry = {
  good?: CatalogSnapshot;
  retryAt: number;
  inflight?: Promise<unknown>;
};

const catalogCache = new Map<string, CacheEntry>();
/**
 * `retryAt` marks a miss: one no live body confirmed (no body at all, or only
 * the snapshot / a stale last-known-good body because the fetch failed)
 * expires with the body fetch's cooldown, one a live body confirmed with the
 * catalog's own TTL, so a model the catalog adds later is found. A hit, which
 * is a usable value, carries none.
 */
type ResolvedEntry = { model: ModelsDevModel | null; retryAt?: number };
const resolvedModelCache = new Map<string, ResolvedEntry>();

function positiveNumber(value: unknown): number | undefined {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim()
        ? Number(value)
        : NaN;
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function stringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const values = [...new Set(value.map(asNonEmptyString).filter((item): item is string => !!item))];
  return values.length ? values : undefined;
}

function mergeRows(base: Row | undefined, override: Row): Row {
  const merged: Row = { ...(base ?? {}), ...override };
  // Nested capability/limit/modalities values are complete table overrides
  // in models.dev; merging the table keeps compatibility with older payloads.
  for (const key of ["limit", "modalities"]) {
    const inherited = asRecord(base?.[key]);
    const local = asRecord(override[key]);
    if (inherited || local) merged[key] = { ...(inherited ?? {}), ...(local ?? {}) };
  }
  return merged;
}

function applyBaseOmissions(merged: Row, override: Row, base: Row): void {
  const omissions = Array.isArray(override.base_model_omit) ? override.base_model_omit : [];
  for (const omission of omissions) {
    if (typeof omission !== "string") continue;
    const [head, ...tail] = omission.split(".");
    if (!head || !(head in base)) continue;
    if (tail.length === 0) {
      if (!(head in override)) delete merged[head];
      continue;
    }
    let overrideCursor: unknown = override;
    for (const part of [head, ...tail]) overrideCursor = asRecord(overrideCursor)?.[part];
    // An explicit provider leaf always wins over base_model_omit.
    if (overrideCursor !== undefined) continue;
    const inherited = asRecord(merged[head]);
    if (!inherited) continue;
    const next = { ...inherited };
    let cursor: Row = next;
    for (const part of tail.slice(0, -1)) {
      const child = asRecord(cursor[part]);
      if (!child) {
        cursor = {};
        break;
      }
      cursor[part] = { ...child };
      cursor = cursor[part] as Row;
    }
    delete cursor[tail[tail.length - 1]!];
    merged[head] = next;
  }
}

interface Candidate {
  providerId?: string;
  key: string;
  row: Row;
}

function providerCandidates(providersValue: unknown): Candidate[] {
  const providers = asRecord(providersValue);
  if (!providers) return [];
  const candidates: Candidate[] = [];
  for (const [providerKey, rawProvider] of Object.entries(providers)) {
    const provider = asRecord(rawProvider);
    const models = asRecord(provider?.models);
    if (!models) continue;
    const providerId = asNonEmptyString(provider?.id) ?? providerKey;
    for (const [modelKey, rawModel] of Object.entries(models)) {
      const row = asRecord(rawModel);
      if (row) candidates.push({ providerId, key: modelKey, row });
    }
  }
  return candidates;
}

function modelTable(body: Row): Row | undefined {
  const root = asRecord(body.catalog) ?? body;
  return asRecord(root.models);
}

function providerTable(body: Row): unknown {
  const root = asRecord(body.catalog) ?? body;
  return root.providers ?? root;
}

function directCandidateIds(candidate: Candidate): string[] {
  const declaredId = asNonEmptyString(candidate.row.id);
  return [...new Set([candidate.key, ...(declaredId ? [declaredId] : [])])];
}

function qualifiedCandidateIds(candidate: Candidate): string[] {
  if (!candidate.providerId) return [];
  return directCandidateIds(candidate).map((id) => `${candidate.providerId}/${id}`);
}

function resolveBaseModel(row: Row, models: Row | undefined): { canonicalId: string; base?: Row } {
  const baseModel = asNonEmptyString(row.base_model);
  if (!baseModel || !models) return { canonicalId: baseModel ?? asNonEmptyString(row.id) ?? "" };
  const base = asRecord(models[baseModel]);
  return { canonicalId: baseModel, ...(base ? { base } : {}) };
}

function normalize(candidate: Candidate, models: Row | undefined): ModelsDevModel {
  const { canonicalId, base } = resolveBaseModel(candidate.row, models);
  const providerRow = base ? mergeRows(base, candidate.row) : candidate.row;
  if (base) applyBaseOmissions(providerRow, candidate.row, base);
  const limit = asRecord(providerRow.limit);
  const modalities = asRecord(providerRow.modalities);
  const capabilities: ModelsDevCapabilities = {};
  for (const key of [
    "tool_call",
    "attachment",
    "reasoning",
    "structured_output",
    "temperature"
  ] as const) {
    const value = providerRow[key];
    if (typeof value === "boolean") capabilities[key] = value;
  }
  const normalizedModalities: ModelsDevModalities = {};
  const input = stringArray(modalities?.input);
  const output = stringArray(modalities?.output);
  if (input) normalizedModalities.input = input;
  if (output) normalizedModalities.output = output;
  if (input) capabilities.vision = input.some((modality) => modality.toLowerCase() === "image");
  const limits: ModelsDevLimits = {};
  for (const key of ["context", "input", "output"] as const) {
    const value = positiveNumber(limit?.[key]);
    if (value !== undefined) limits[key] = value;
  }
  const name = asNonEmptyString(providerRow.name);
  const family = asNonEmptyString(providerRow.family);
  const costRow = asRecord(providerRow.cost);
  const cost: ModelsDevCost = {};
  for (const [field, key] of [
    ["input", "input"],
    ["output", "output"],
    ["cache_read", "cacheRead"],
    ["cache_write", "cacheWrite"]
  ] as const) {
    const value = costRow?.[field];
    if (typeof value === "number" && Number.isFinite(value) && value >= 0) cost[key] = value;
  }
  return {
    canonicalId: canonicalId || `${candidate.providerId ?? ""}/${candidate.key}`,
    modelId: asNonEmptyString(candidate.row.id) ?? candidate.key,
    ...(candidate.providerId ? { providerId: candidate.providerId } : {}),
    ...(name ? { name } : {}),
    ...(family ? { family } : {}),
    capabilities,
    modalities: normalizedModalities,
    limits,
    ...(Object.keys(cost).length > 0 ? { cost } : {}),
    source: "models.dev"
  };
}

/** Parse api.json, catalog.json, or a small provider-map fixture. */
export function parseModelsDevCatalog(
  body: unknown,
  requestedModelId: string
): ModelsDevModel | undefined {
  const root = asRecord(body);
  const requested = requestedModelId.trim();
  if (!root || !requested) return undefined;
  const candidates = providerCandidates(providerTable(root));
  // Prefer a real provider-qualified match. Relay catalogs commonly reuse a
  // lab id such as `openai/gpt-5.4` as their own model key; counting those
  // direct keys alongside `provider/model` made the canonical provider entry
  // look ambiguous in the live api.json catalog.
  const qualified = candidates.filter((candidate) =>
    qualifiedCandidateIds(candidate).includes(requested)
  );
  const matches =
    qualified.length > 0
      ? qualified
      : candidates.filter((candidate) => directCandidateIds(candidate).includes(requested));
  if (matches.length !== 1) return undefined;
  return normalize(matches[0]!, modelTable(root));
}

/**
 * What a failed refresh falls back to: the last payload this process fetched,
 * else — for the public catalog only — the snapshot shipped with the runtime
 * (`npm run models-dev:snapshot`), so an offline first start still knows a
 * hosted model's window instead of planning it at the 65 536 default.
 */
function lastKnownBody(url: string, entry: CacheEntry): unknown {
  return entry.good?.body ?? (url === DEFAULT_URL ? bundledSnapshot : undefined);
}

/** Drop all process-cached payloads; useful for tests and explicit refreshes. */
export function resetModelsDevCatalogCache(): void {
  catalogCache.clear();
  resolvedModelCache.clear();
}

function resolvedKey(modelId: string, providerId?: string): string {
  return `${providerId?.trim() ?? ""}::${modelId.trim()}`;
}

/** Cached-only lookup for synchronous request assembly. */
export function cachedModelsDevModel(
  modelId: string,
  providerId?: string
): ModelsDevModel | null | undefined {
  return resolvedModelCache.get(resolvedKey(modelId, providerId))?.model;
}

/**
 * True when no prime ran for this pick yet, or the last one found no model
 * and its cooldown (unreachable catalog) or the catalog TTL (not listed) has
 * passed.
 */
export function modelsDevNeedsPriming(
  modelId: string,
  providerId?: string,
  now: () => number = Date.now
): boolean {
  const entry = resolvedModelCache.get(resolvedKey(modelId, providerId));
  return !entry || (entry.retryAt !== undefined && entry.retryAt <= now());
}

async function fetchCatalog(
  url: string,
  fetchImpl: (input: string, init?: RequestInit) => Promise<Response>,
  timeoutMs: number,
  adaptBody: (body: unknown) => unknown = (body) => body
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();
  try {
    const response = await fetchImpl(url, {
      signal: controller.signal,
      headers: { accept: "application/json" }
    });
    if (!response.ok) return undefined;
    const body = adaptBody(await response.json());
    const root = asRecord(body);
    return root && providerCandidates(providerTable(root)).length > 0 ? body : undefined;
  } catch (error) {
    noteSuppressedError("models-dev-catalog.fetchCatalog", error, "probe");
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

interface CatalogLookup {
  model?: ModelsDevModel | undefined;
  /** False for a miss that no live body confirmed: the fetch failed and only a fallback body (or none) was asked. */
  settled: boolean;
  /** When an unsettled lookup may fetch again. */
  retryAt: number;
}

async function lookupCatalog(
  modelId: string,
  options: ModelsDevCatalogOptions
): Promise<CatalogLookup> {
  const url = (options.url ?? DEFAULT_URL).trim();
  const unsettled: CatalogLookup = { settled: false, retryAt: 0 };
  if (!url || url.length > MAX_URL_LENGTH) return unsettled;
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    return unsettled;
  }
  if (
    parsedUrl.protocol !== "https:" &&
    parsedUrl.hostname !== "localhost" &&
    parsedUrl.hostname !== "127.0.0.1"
  )
    return unsettled;

  const now = options.now ?? Date.now;
  const current = now();
  let entry = catalogCache.get(url);
  if (entry?.good && entry.good.expiresAt > current) {
    return { model: parseModelsDevCatalog(entry.good.body, modelId), settled: true, retryAt: 0 };
  }
  if (!entry) {
    entry = { retryAt: 0 };
    catalogCache.set(url, entry);
  }
  const fromFallback = (): CatalogLookup => {
    const model = parseModelsDevCatalog(lastKnownBody(url, entry), modelId);
    return { model, settled: model !== undefined, retryAt: entry.retryAt };
  };
  if (entry.inflight) {
    const body = await entry.inflight;
    if (body === undefined) return fromFallback();
    return { model: parseModelsDevCatalog(body, modelId), settled: true, retryAt: 0 };
  }
  if (entry.retryAt > current) return fromFallback();

  const request = fetchCatalog(
    url,
    options.fetchImpl ?? fetch,
    Math.max(100, options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    options.adaptBody
  );
  entry.inflight = request;
  const body = await request;
  delete entry.inflight;
  if (body === undefined) {
    entry.retryAt = now() + FAILURE_RETRY_MS;
    return fromFallback();
  }
  entry.good = { body, expiresAt: now() + Math.max(1_000, options.ttlMs ?? DEFAULT_TTL_MS) };
  entry.retryAt = 0;
  return { model: parseModelsDevCatalog(body, modelId), settled: true, retryAt: 0 };
}

/**
 * Fetches at most once per cache window (concurrent calls share one request).
 * A failed refresh returns the last known good payload and suppresses retries
 * for a short cooldown, so a catalog outage does not add work to every turn.
 */
export async function getModelsDevModel(
  modelId: string,
  options: ModelsDevCatalogOptions = {}
): Promise<ModelsDevModel | undefined> {
  return (await lookupCatalog(modelId, options)).model;
}

/**
 * Mokun provider ids whose models.dev provider key differs. Without the right
 * key only the bare id is looked up, and ids several hosts serve (open-weight
 * repos on Together) are ambiguous there — measured 6/29 Together models
 * resolved unmapped vs 29/29 mapped (api.json).
 */
const MODELS_DEV_PROVIDER_KEYS: Readonly<Record<string, string>> = {
  gemini: "google",
  together: "togetherai",
  fireworks: "fireworks-ai",
  novita: "novita-ai",
  moonshot: "moonshotai",
  dashscope: "alibaba",
  opencodego: "opencode-go",
  chatgpt: "openai"
};

/** Hosted providers models.dev has no catalog for: no snapshot entry, no lookup key. */
export const MODELS_DEV_UNLISTED_PROVIDERS: ReadonlySet<string> = new Set(["sambanova"]);

/** models.dev provider key for a Mokun provider id. */
export function modelsDevProviderKey(providerId: string): string {
  return MODELS_DEV_PROVIDER_KEYS[providerId] ?? providerId;
}

/** Keep a record found outside the provider catalog for a served id until the catalog TTL. */
export function rememberModelsDevModel(
  servedId: string,
  providerId: string | undefined,
  model: ModelsDevModel
): void {
  resolvedModelCache.set(resolvedKey(servedId, providerId), {
    model,
    retryAt: Date.now() + DEFAULT_TTL_MS
  });
}

/**
 * Prime a provider-qualified id first, then accept an unqualified id only when
 * the catalog says it is unique. Both queries share the same downloaded body.
 * A served id the catalog does not know (Azure deployment, proxy alias) is
 * looked up through the catalog ids it stands for (`modelIdentityTargets`).
 * The cache stays keyed by Mokun's provider id and the SERVED id (what
 * `cachedModelsDevModel` reads), so every consumer sees the target's record.
 */
export async function primeModelsDevModel(
  modelId: string,
  providerId?: string,
  options: ModelsDevCatalogOptions = {},
  endpointUrl?: string
): Promise<ModelsDevModel | undefined> {
  const provider = providerId?.trim();
  const catalogProvider = provider ? modelsDevProviderKey(provider) : undefined;
  const names = [modelId.trim(), ...modelIdentityTargets(modelId, endpointUrl)];
  return primeModelsDevRecord(modelId, provider, names, options, catalogProvider);
}

/** Keeps the record of the first name the catalog knows under the served id. */
export async function primeModelsDevRecord(
  servedId: string,
  providerId: string | undefined,
  names: readonly string[],
  options: ModelsDevCatalogOptions,
  catalogProvider?: string
): Promise<ModelsDevModel | undefined> {
  const id = servedId.trim();
  const provider = providerId?.trim();
  if (!id) return undefined;
  let lookup: CatalogLookup = { settled: false, retryAt: 0 };
  for (const name of names) {
    lookup = await lookupModelsDevId(name, catalogProvider, options);
    if (lookup.model) break;
  }
  const now = options.now ?? Date.now;
  const missRetryAt = lookup.settled
    ? now() + Math.max(1_000, options.ttlMs ?? DEFAULT_TTL_MS)
    : lookup.retryAt;
  resolvedModelCache.set(resolvedKey(id, provider), {
    model: lookup.model ?? null,
    ...(lookup.model ? {} : { retryAt: missRetryAt })
  });
  return lookup.model;
}

async function lookupModelsDevId(
  id: string,
  catalogProvider: string | undefined,
  options: ModelsDevCatalogOptions
): Promise<CatalogLookup> {
  const qualified =
    catalogProvider && !id.startsWith(`${catalogProvider}/`)
      ? `${catalogProvider}/${id}`
      : undefined;
  const first = qualified ? await lookupCatalog(qualified, options) : undefined;
  return first?.model ? first : lookupCatalog(id, options);
}
