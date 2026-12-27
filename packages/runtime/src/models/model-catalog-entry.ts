/**
 * What is held about one provider's model catalog, how an attempt's answer is
 * written into it, and what of it survives a restart.
 */

import type { ProviderModel } from "../provider/openai-compatible-gateway.js";
import { catalogTtlMs } from "./provider-catalog-status.js";
import { trimTrailing } from "../utils/char-trim.js";
import { truncate } from "../utils/text-utils.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import {
  loadCatalogFile,
  persistedModel,
  saveCatalogFile,
  type PersistedCatalog
} from "./provider-catalog-disk-cache.js";
import { NO_CATALOG_FACTS, backoffDelayMs, type CatalogFacts } from "./provider-catalog-status.js";
import { isLocalServingProviderUrl } from "./provider-url-utils.js";
import {
  getServingModelDescriptor,
  recordServingModelDescriptor
} from "./serving-model-registry.js";
import type { ModelCatalog } from "./types.js";

export interface CatalogEntry {
  baseUrl: string;
  models: ProviderModel[];
  fetchedAt: number | null;
  etag: string | undefined;
  lastCheckedAt: number | null;
  lastError: string | null;
  /** HTTP status of the failure behind `lastError`; in memory only. */
  errorStatus?: number | undefined;
  /** The last attempt failed with HTTP 401/403; cleared by the next live listing. */
  authRejected: boolean;
  /** Consecutive failed attempts; backoff state is per run, never persisted. */
  failures: number;
  nextRetryAt: number | null;
  /** `models` as a set, built on first lookup; dropped by each live listing. */
  idSet?: ReadonlySet<string>;
}

/**
 * Characters of a discovery failure kept for display.
 * @provenance cap
 */
const ERROR_SUMMARY_CHARS = 240;

export function emptyEntry(baseUrl: string): CatalogEntry {
  return {
    baseUrl,
    models: [],
    fetchedAt: null,
    etag: undefined,
    lastCheckedAt: null,
    lastError: null,
    authRejected: false,
    failures: 0,
    nextRetryAt: null
  };
}

/**
 * A hosted gateway's descriptor is an authenticated listing fact that outlives
 * a restart; a local server's loaded context changes between runs and is
 * probed live, so its descriptor is neither kept on disk nor restored.
 */
function portableServing(provider: string, baseUrl: string, models: ProviderModel[]) {
  if (!isLocalServingProviderUrl(baseUrl, provider)) return models;
  return models.map(({ serving: _live, ...model }) => model);
}

/** Back into the registry; a descriptor recorded by a live listing this run is fresher than the file. */
function restoreServing(baseUrl: string, models: ProviderModel[]): void {
  for (const { serving } of models) {
    if (serving && !getServingModelDescriptor(baseUrl, serving.requestedModelId)) {
      recordServingModelDescriptor(baseUrl, serving);
    }
  }
}

export function factsOf(entry: CatalogEntry | undefined): CatalogFacts {
  if (!entry) return NO_CATALOG_FACTS;
  return {
    modelCount: entry.models.length,
    fetchedAt: entry.fetchedAt,
    lastCheckedAt: entry.lastCheckedAt,
    lastError: entry.lastError,
    nextRetryAt: entry.nextRetryAt,
    errorStatus: entry.errorStatus
  };
}

export function cachedOf(entry: CatalogEntry): ModelCatalog {
  return { models: entry.models, source: "cache", fetchedAt: entry.fetchedAt ?? 0 };
}

/** The answer when nothing was asked, or the answer no longer counts. */
export function outcomeFromCache(entry: CatalogEntry | undefined): {
  catalog: ModelCatalog | null;
  error: string | null;
} {
  const catalog = entry && entry.models.length > 0 ? cachedOf(entry) : null;
  return { catalog, error: entry?.lastError ?? null };
}

export function recordSuccess(
  entry: CatalogEntry,
  listed: ProviderModel[],
  baseUrl: string,
  etag: string | undefined,
  at: number
): void {
  entry.models = listed.map((model) => {
    const serving = getServingModelDescriptor(baseUrl, model.id);
    return serving ? { ...model, serving } : model;
  });
  delete entry.idSet;
  entry.fetchedAt = at;
  entry.etag = etag;
  entry.lastError = null;
  delete entry.errorStatus;
  entry.authRejected = false;
  entry.failures = 0;
  entry.nextRetryAt = null;
}

/** A fallback list (configured deployments) serves the picker when nothing else is cached; it is not a live listing. */
export function recordFailure(
  entry: CatalogEntry,
  listed: ProviderModel[],
  failure: unknown,
  at: number
): void {
  if (entry.models.length === 0) entry.models = listed;
  entry.lastError = truncate(unknownErrorMessage(failure), ERROR_SUMMARY_CHARS);
  const status = (failure as { status?: unknown } | null)?.status;
  entry.errorStatus = typeof status === "number" ? status : undefined;
  entry.failures += 1;
  entry.nextRetryAt = at + backoffDelayMs(entry.failures);
}

/** Adds the catalogs of the file to `entries`. */
export function restoreEntries(entries: Map<string, CatalogEntry>, cachePath: string): void {
  for (const [provider, saved] of loadCatalogFile(cachePath)) {
    const models = portableServing(provider, saved.baseUrl, saved.models);
    restoreServing(saved.baseUrl, models);
    entries.set(provider, {
      ...emptyEntry(saved.baseUrl),
      models,
      fetchedAt: saved.fetchedAt,
      etag: saved.etag,
      lastCheckedAt: saved.lastCheckedAt,
      lastError: saved.lastError,
      authRejected: saved.authRejected === true
    });
  }
}

export function saveEntries(entries: ReadonlyMap<string, CatalogEntry>, cachePath: string): void {
  const saved = new Map<string, PersistedCatalog>();
  for (const [provider, entry] of entries) {
    saved.set(provider, {
      baseUrl: entry.baseUrl,
      models: portableServing(provider, entry.baseUrl, entry.models).map(persistedModel),
      fetchedAt: entry.fetchedAt,
      ...(entry.etag ? { etag: entry.etag } : {}),
      lastCheckedAt: entry.lastCheckedAt,
      lastError: entry.lastError,
      ...(entry.authRejected ? { authRejected: true } : {})
    });
  }
  saveCatalogFile(cachePath, saved);
}

/** The live listing held for exactly this base URL, while it is within its TTL. */
export function freshListing(
  entries: ReadonlyMap<string, CatalogEntry>,
  baseUrl: string,
  now: number
): readonly ProviderModel[] | undefined {
  const wanted = trimTrailing(baseUrl, "/");
  for (const [provider, entry] of entries) {
    if (entry.fetchedAt === null || trimTrailing(entry.baseUrl, "/") !== wanted) continue;
    if (now - entry.fetchedAt < catalogTtlMs(provider, entry.baseUrl)) return entry.models;
  }
  return undefined;
}
