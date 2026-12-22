import type { ProviderModel } from "../provider/openai-compatible-gateway.js";
import {
  isLocalServingProviderUrl,
  isSelfHostedProviderUrl
} from "../provider/provider-url-utils.js";
import type { ProviderGateway } from "../provider/provider-types.js";
import { ProviderNotSelectedError } from "../provider/unselected-provider-gateway.js";
import { truncate } from "../utils/text-utils.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import {
  loadCatalogFile,
  persistedModel,
  saveCatalogFile,
  type PersistedCatalog
} from "./provider-catalog-disk-cache.js";
import {
  NO_CATALOG_FACTS,
  backoffDelayMs,
  catalogNeedsRevalidation,
  catalogStatusRow,
  catalogTtlMs,
  inBackoff,
  isAuthRejection,
  type CatalogFacts,
  type ProviderCatalogStatusRow
} from "./provider-catalog-status.js";
import type { ListingRow } from "./model-listing-facts.js";
import {
  getServingModelDescriptor,
  recordServingModelDescriptor
} from "./serving-model-registry.js";
import type { FetchLike } from "./serving-metadata-probe.js";
import type { ModelCatalog } from "./types.js";
import { fetchLmStudioServingCatalog } from "./lmstudio-native-listing.js";
import { trimTrailing } from "../utils/char-trim.js";

type CatalogGateway = Pick<ProviderGateway, "listModels"> &
  Partial<
    Pick<
      ProviderGateway,
      | "getEndpointUrl"
      | "knownModelCatalog"
      | "seedModelCatalog"
      | "modelListFailure"
      | "sendsApiKey"
      | "modelListFailureStatus"
      | "getProbeHeaders"
    >
  >;

/** `explicit` is a user or settings action and ignores backoff; `automatic` honors it. */
export type CatalogTrigger = "automatic" | "explicit";

export interface ModelDiscoveryDeps {
  /** Gateway of a provider id (the host: `RoleGatewayRegistry.gatewayForProvider`). */
  resolveGateway(provider: string): CatalogGateway;
  /** The settings provider — the only one revalidated in the background; empty = none chosen, nothing is fetched. */
  defaultProvider(): string;
  /** Catalog file; without it the catalogs live in memory only. */
  cachePath?: string;
  /** Test seam — production uses `Date.now`. */
  now?: () => number;
  /** Test seam — production uses the global `fetch` for the native-listing read. */
  fetchImpl?: FetchLike;
}

export interface CatalogRefreshOutcome {
  /** The live listing, the cached one when this attempt failed, null when nothing is known. */
  catalog: ModelCatalog | null;
  /** Why the attempt failed; null after a live listing. */
  error: string | null;
  /** The thrown error behind `error`, when the gateway threw. */
  failure?: unknown;
}

interface CatalogEntry {
  baseUrl: string;
  models: ProviderModel[];
  fetchedAt: number | null;
  etag: string | undefined;
  lastCheckedAt: number | null;
  lastError: string | null;
  /** The last attempt failed with HTTP 401/403; cleared by the next live listing. */
  authRejected: boolean;
  /** Consecutive failed attempts; backoff state is per run, never persisted. */
  failures: number;
  nextRetryAt: number | null;
  /** `models` as a set, built on first lookup; dropped by each live listing. */
  idSet?: ReadonlySet<string>;
}

interface InFlightAttempt {
  gateway: CatalogGateway | null;
  outcome: Promise<CatalogRefreshOutcome>;
}

/**
 * Characters of a discovery failure kept for display.
 * @provenance cap
 */
const ERROR_SUMMARY_CHARS = 240;

/**
 * Least time between two re-lists of one self-hosted provider that a client
 * view's opening asks for; reopening the Providers page or the model picker
 * faster than this reuses the last answer.
 * @provenance design
 */
const OPEN_RELIST_INTERVAL_MS = 30_000;

function emptyEntry(baseUrl: string): CatalogEntry {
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

function factsOf(entry: CatalogEntry | undefined): CatalogFacts {
  if (!entry) return NO_CATALOG_FACTS;
  return {
    modelCount: entry.models.length,
    fetchedAt: entry.fetchedAt,
    lastCheckedAt: entry.lastCheckedAt,
    lastError: entry.lastError,
    nextRetryAt: entry.nextRetryAt
  };
}

/**
 * The one owner of every provider's model catalog: what a provider lists, how
 * fresh that is, whether it answers, and what survives a restart. Fetches are
 * single-flight per provider connection and never retried inline; only
 * automatic attempts wait out a backoff. An attempt on a gateway that was
 * replaced meanwhile is neither joined nor recorded.
 */
export class ModelDiscoveryService {
  private entries: Map<string, CatalogEntry> | null = null;
  /** Keyed with the gateway the attempt runs on: a replaced connection is not joined. */
  private readonly inFlight = new Map<string, InFlightAttempt>();
  private readonly seeded = new WeakSet<object>();
  private readonly listeners = new Set<() => void>();
  private readonly liveListeners = new Set<(baseUrl: string) => void>();
  private lastSignature = "";
  private readonly openRelistAt = new Map<string, number>();

  constructor(private readonly deps: ModelDiscoveryDeps) {}

  /** A host with one gateway and no disk cache (the CLI's model commands). */
  static forGateway(gateway: CatalogGateway & Pick<ProviderGateway, "getProviderIdentity">) {
    return new ModelDiscoveryService({
      resolveGateway: () => gateway,
      defaultProvider: () => gateway.getProviderIdentity?.() ?? "default"
    });
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  private loaded(): Map<string, CatalogEntry> {
    if (this.entries) return this.entries;
    this.entries = new Map();
    if (this.deps.cachePath) {
      for (const [provider, saved] of loadCatalogFile(this.deps.cachePath)) {
        const models = portableServing(provider, saved.baseUrl, saved.models);
        restoreServing(saved.baseUrl, models);
        this.entries.set(provider, {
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
    return this.entries;
  }

  private providerId(provider: string | undefined): string {
    return provider?.trim() || this.deps.defaultProvider();
  }

  private gatewayOf(provider: string): CatalogGateway | null {
    try {
      return this.deps.resolveGateway(provider);
    } catch (error) {
      noteSuppressedError("model-discovery.resolveGateway", error, "probe");
      return null;
    }
  }

  /** A catalog listed from another base URL is a miss: the entry is dropped. */
  private entryFor(provider: string): CatalogEntry | undefined {
    const entry = this.loaded().get(provider);
    if (!entry) return undefined;
    const baseUrl = this.gatewayOf(provider)?.getEndpointUrl?.();
    if (baseUrl !== undefined && baseUrl !== entry.baseUrl) {
      this.loaded().delete(provider);
      return undefined;
    }
    return entry;
  }

  /** Cached models of a provider; no network. */
  cachedCatalog(provider?: string): ModelCatalog | null {
    const entry = this.entryFor(this.providerId(provider));
    if (!entry || entry.models.length === 0) return null;
    return { models: entry.models, source: "cache", fetchedAt: entry.fetchedAt ?? 0 };
  }

  /**
   * The live listing held for exactly this base URL while it is within its
   * TTL: what the serving probes read instead of fetching `/models` again.
   */
  listingFor(baseUrl: string): readonly ListingRow[] | undefined {
    const wanted = trimTrailing(baseUrl, "/");
    const now = this.now();
    for (const [provider, entry] of this.loaded()) {
      if (entry.fetchedAt === null || trimTrailing(entry.baseUrl, "/") !== wanted) continue;
      if (now - entry.fetchedAt < catalogTtlMs(provider, entry.baseUrl)) {
        return entry.models;
      }
    }
    return undefined;
  }

  /**
   * The ids a provider lists, as evidence of what it does not offer: only
   * while the held catalog stems from a live listing and the last attempt did
   * not fail. A down provider, a fallback list or no listing is no evidence.
   */
  listedModelIds(provider: string): ReadonlySet<string> | undefined {
    const entry = this.entryFor(provider);
    if (!entry || entry.fetchedAt === null || entry.lastError !== null) return undefined;
    entry.idSet ??= new Set(entry.models.map((model) => model.id));
    return entry.idSet;
  }

  /** Missing, expired or last failed — and not waiting out a backoff. */
  needsRevalidation(provider?: string): boolean {
    const id = this.providerId(provider);
    if (id === "") return false;
    const entry = this.entryFor(id);
    const baseUrl = entry?.baseUrl ?? this.gatewayOf(id)?.getEndpointUrl?.() ?? "";
    return catalogNeedsRevalidation(factsOf(entry), catalogTtlMs(id, baseUrl), this.now());
  }

  /** The base URL the provider's catalog is listed from; empty when it has none. */
  endpointOf(provider: string): string {
    return this.entryFor(provider)?.baseUrl ?? this.gatewayOf(provider)?.getEndpointUrl?.() ?? "";
  }

  /**
   * Stale-while-revalidate for the settings provider: its cached catalog now,
   * and — when `revalidate` is set and it needs one — a background fetch.
   */
  startDefaultProvider(options: { revalidate: boolean }): {
    cached: ModelCatalog | null;
    revalidation: Promise<CatalogRefreshOutcome> | null;
  } {
    const provider = this.deps.defaultProvider();
    return {
      cached: this.cachedCatalog(provider),
      revalidation:
        options.revalidate && this.needsRevalidation(provider)
          ? this.refresh(provider, "automatic")
          : null
    };
  }

  /**
   * Revalidate these providers' catalogs in the background, each only when due
   * (within its TTL or waiting out a backoff nothing is fetched). Nothing is
   * awaited by the caller and no failure escapes; the returned promise settles
   * once every started attempt has.
   */
  revalidateProviders(providers: Iterable<string>): Promise<void> {
    const started: Promise<unknown>[] = [];
    for (const provider of new Set(providers)) {
      if (provider === "" || !this.needsRevalidation(provider)) continue;
      started.push(
        this.refresh(provider, "automatic").catch((error: unknown) => {
          noteSuppressedError("model-discovery.revalidateProviders", error, "best-effort");
        })
      );
    }
    return Promise.all(started).then(() => undefined);
  }

  /**
   * A client opened a view of these catalogs (the Providers page, the model
   * picker). A self-hosted server that is down or unchecked is asked again
   * past its backoff, since the user may just have started it, at most once
   * per `OPEN_RELIST_INTERVAL_MS`; every other provider revalidates as due,
   * and only when `automatic` refreshes are on.
   */
  revalidateOnOpen(providers: Iterable<string>, options: { automatic: boolean }): Promise<void> {
    const now = this.now();
    const started: Promise<unknown>[] = [];
    for (const provider of new Set(providers)) {
      if (provider === "") continue;
      const trigger = this.openTrigger(provider, now, options.automatic);
      if (!trigger) continue;
      if (trigger === "explicit") this.openRelistAt.set(provider, now);
      started.push(
        this.refresh(provider, trigger).catch((error: unknown) => {
          noteSuppressedError("model-discovery.revalidateOnOpen", error, "best-effort");
        })
      );
    }
    return Promise.all(started).then(() => undefined);
  }

  private openTrigger(provider: string, now: number, automatic: boolean): CatalogTrigger | null {
    const entry = this.entryFor(provider);
    const down = entry === undefined || entry.lastError !== null || entry.fetchedAt === null;
    const asked = this.openRelistAt.get(provider);
    if (
      down &&
      isSelfHostedProviderUrl(this.endpointOf(provider)) &&
      (asked === undefined || now - asked >= OPEN_RELIST_INTERVAL_MS)
    ) {
      return "explicit";
    }
    return automatic && this.needsRevalidation(provider) ? "automatic" : null;
  }

  /**
   * Fetch a provider's catalog now. A failed fetch still answers with the
   * cached list; it throws only when nothing is known.
   */
  async discover(options?: { provider?: string; trigger?: CatalogTrigger }): Promise<ModelCatalog> {
    const outcome = await this.refresh(
      this.providerId(options?.provider),
      options?.trigger ?? "explicit"
    );
    if (outcome.catalog) return outcome.catalog;
    throw outcome.failure instanceof Error
      ? outcome.failure
      : new Error(outcome.error ?? "Model catalog unavailable");
  }

  refresh(provider: string, trigger: CatalogTrigger): Promise<CatalogRefreshOutcome> {
    if (provider === "") {
      const failure = new ProviderNotSelectedError();
      return Promise.resolve({ catalog: null, error: failure.message, failure });
    }
    const gateway = this.gatewayOf(provider);
    const running = this.inFlight.get(provider);
    if (running?.gateway === gateway) return running.outcome;
    if (trigger === "automatic" && this.inBackoff(provider)) {
      return Promise.resolve(this.outcomeFromCache(this.entryFor(provider)));
    }
    const started: InFlightAttempt = {
      gateway,
      outcome: this.attempt(provider, gateway).finally(() => {
        if (this.inFlight.get(provider) === started) this.inFlight.delete(provider);
      })
    };
    this.inFlight.set(provider, started);
    return started.outcome;
  }

  private inBackoff(provider: string): boolean {
    return inBackoff(factsOf(this.entryFor(provider)), this.now());
  }

  private outcomeFromCache(entry: CatalogEntry | undefined): CatalogRefreshOutcome {
    const catalog = entry && entry.models.length > 0 ? this.cachedOf(entry) : null;
    return { catalog, error: entry?.lastError ?? null };
  }

  private cachedOf(entry: CatalogEntry): ModelCatalog {
    return { models: entry.models, source: "cache", fetchedAt: entry.fetchedAt ?? 0 };
  }

  private async attempt(
    provider: string,
    gateway: CatalogGateway | null
  ): Promise<CatalogRefreshOutcome> {
    if (!gateway) {
      return { catalog: null, error: `Provider "${provider}" is not configured` };
    }
    const baseUrl = gateway.getEndpointUrl?.() ?? "";
    const entry = this.entryFor(provider) ?? emptyEntry(baseUrl);
    this.loaded().set(provider, entry);
    this.seed(gateway, entry);

    const startedAt = this.now();
    let listed: ProviderModel[] = [];
    let failure: unknown;
    try {
      listed = await gateway.listModels(true);
    } catch (error) {
      failure = error;
    }
    // The answer belongs to a connection that was replaced while it ran (a key
    // arriving after boot): it says nothing about the provider's current state.
    if (this.gatewayOf(provider) !== gateway) {
      return this.outcomeFromCache(this.entryFor(provider));
    }
    const evidence = gateway.knownModelCatalog?.();
    // A loopback server that is down answers `[]`, a warm gateway answers its
    // old list: only a listing stamped after this attempt began is live.
    const live =
      failure === undefined &&
      (!gateway.knownModelCatalog || (evidence?.fetchedAt ?? -1) >= startedAt);

    const finishedAt = this.now();
    entry.lastCheckedAt = finishedAt;
    if (live) {
      this.recordSuccess(entry, listed, baseUrl, evidence?.etag, finishedAt);
    } else {
      failure ??= new Error(gateway.modelListFailure?.() ?? `No live model list from ${baseUrl}`);
      this.recordFailure(entry, listed, failure, finishedAt);
      entry.authRejected =
        gateway.sendsApiKey?.() !== false &&
        isAuthRejection(
          (failure as { status?: number } | null)?.status ?? gateway.modelListFailureStatus?.()
        );
    }
    if (live && provider === "lmstudio") await this.recordNativeListing(gateway, baseUrl);
    this.persist();
    if (live) this.notifyLive(baseUrl);
    this.notify();
    return {
      catalog: live
        ? { models: entry.models, source: "live", fetchedAt: entry.fetchedAt ?? finishedAt }
        : entry.models.length > 0
          ? this.cachedOf(entry)
          : null,
      error: entry.lastError,
      ...(live ? {} : { failure })
    };
  }

  /** LM Studio's own listing knows what is loaded; its rows become the serving evidence of each model. */
  private async recordNativeListing(gateway: CatalogGateway, baseUrl: string): Promise<void> {
    const headers = gateway.getProbeHeaders?.();
    const descriptors = await fetchLmStudioServingCatalog(baseUrl, {
      ...(headers && Object.keys(headers).length > 0 ? { headers } : {}),
      ...(this.deps.fetchImpl ? { fetchImpl: this.deps.fetchImpl } : {})
    });
    for (const descriptor of descriptors) recordServingModelDescriptor(baseUrl, descriptor);
  }

  private seed(gateway: CatalogGateway, entry: CatalogEntry): void {
    if (this.seeded.has(gateway) || entry.fetchedAt === null || entry.models.length === 0) return;
    this.seeded.add(gateway);
    gateway.seedModelCatalog?.({
      models: entry.models,
      fetchedAt: entry.fetchedAt,
      ...(entry.etag ? { etag: entry.etag } : {})
    });
  }

  private recordSuccess(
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
    entry.authRejected = false;
    entry.failures = 0;
    entry.nextRetryAt = null;
  }

  /** A fallback list (configured deployments) serves the picker when nothing else is cached; it is not a live listing. */
  private recordFailure(
    entry: CatalogEntry,
    listed: ProviderModel[],
    failure: unknown,
    at: number
  ): void {
    if (entry.models.length === 0) entry.models = listed;
    entry.lastError = truncate(unknownErrorMessage(failure), ERROR_SUMMARY_CHARS);
    entry.failures += 1;
    entry.nextRetryAt = at + backoffDelayMs(entry.failures);
  }

  private persist(): void {
    if (!this.deps.cachePath) return;
    const saved = new Map<string, PersistedCatalog>();
    for (const [provider, entry] of this.loaded()) {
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
    saveCatalogFile(this.deps.cachePath, saved);
  }

  /** Default provider first (none while no provider is chosen), then every provider with a cached catalog or a check this run. */
  statusRows(): ProviderCatalogStatusRow[] {
    const now = this.now();
    const defaultId = this.deps.defaultProvider();
    const providers = [...this.loaded().keys()].filter((id) => id !== defaultId).sort();
    return (defaultId === "" ? providers : [defaultId, ...providers]).map((provider) => {
      const entry = this.entryFor(provider);
      const baseUrl = entry?.baseUrl ?? this.gatewayOf(provider)?.getEndpointUrl?.() ?? "";
      return catalogStatusRow(
        provider,
        provider === defaultId,
        factsOf(entry),
        catalogTtlMs(provider, baseUrl),
        now
      );
    });
  }

  /**
   * A chat request to the provider was turned away with HTTP 401/403: the same
   * fact a rejected listing records, kept until a listing succeeds.
   */
  noteAuthRejected(provider: string): void {
    const entry =
      this.entryFor(provider) ?? emptyEntry(this.gatewayOf(provider)?.getEndpointUrl?.() ?? "");
    if (entry.authRejected) return;
    entry.authRejected = true;
    this.loaded().set(provider, entry);
    this.persist();
    this.notify();
  }

  /** The provider's last listing or chat request was turned away with HTTP 401/403 and no listing has succeeded since. */
  authRejected(provider: string): boolean {
    return this.entryFor(provider)?.authRejected === true;
  }

  /** Called when a status row (or the catalog behind it) changed. Returns unsubscribe. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Called with the server's address after a provider listed live: what a
   * server loaded (its context window above all) may have changed since.
   */
  onLiveListing(listener: (baseUrl: string) => void): () => void {
    this.liveListeners.add(listener);
    return () => this.liveListeners.delete(listener);
  }

  private notifyLive(baseUrl: string): void {
    for (const listener of this.liveListeners) {
      try {
        listener(baseUrl);
      } catch (error) {
        noteSuppressedError("model-discovery.live-listener", error, "best-effort");
      }
    }
  }

  private notify(): void {
    const signature = JSON.stringify(this.statusRows());
    if (signature === this.lastSignature) return;
    this.lastSignature = signature;
    for (const listener of this.listeners) {
      try {
        listener();
      } catch (error) {
        noteSuppressedError("model-discovery.listener", error, "best-effort");
      }
    }
  }
}
