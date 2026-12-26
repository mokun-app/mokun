import type { ProviderGateway } from "./provider-types.js";
import { ProviderNotSelectedError } from "./unselected-provider-gateway.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import {
  cachedOf,
  emptyEntry,
  factsOf,
  outcomeFromCache,
  recordFailure,
  recordSuccess,
  restoreEntries,
  saveEntries,
  type CatalogEntry
} from "./model-catalog-entry.js";
import {
  askListing,
  recordNativeListing,
  rejectedKey,
  seedCatalog,
  type CatalogGateway
} from "./model-catalog-listing.js";
import { CatalogListeners } from "./model-catalog-listeners.js";
import {
  catalogNeedsRevalidation,
  catalogStatusRow,
  catalogTtlMs,
  inBackoff,
  openViewTrigger,
  type CatalogTrigger,
  type ProviderCatalogStatusRow
} from "./provider-catalog-status.js";
import type { ListingRow } from "./model-listing-facts.js";
import type { FetchLike } from "./serving-metadata-probe.js";
import type { ModelCatalog } from "./types.js";
import { trimTrailing } from "../utils/char-trim.js";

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

interface InFlightAttempt {
  gateway: CatalogGateway | null;
  outcome: Promise<CatalogRefreshOutcome>;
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
  private readonly listeners = new CatalogListeners();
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
    if (this.deps.cachePath) restoreEntries(this.entries, this.deps.cachePath);
    return this.entries;
  }

  private providerId(provider: string | undefined): string {
    return provider?.trim() || this.deps.defaultProvider();
  }

  private gatewayOf(provider: string): CatalogGateway | null {
    try {
      return this.deps.resolveGateway(provider);
    } catch (error) {
      noteSuppressedError("model-discovery-service.resolveGateway", error, "probe");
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
    return cachedOf(entry);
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
          noteSuppressedError("model-discovery-service.revalidateProviders", error, "best-effort");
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
          noteSuppressedError("model-discovery-service.revalidateOnOpen", error, "best-effort");
        })
      );
    }
    return Promise.all(started).then(() => undefined);
  }

  private openTrigger(provider: string, now: number, automatic: boolean): CatalogTrigger | null {
    return openViewTrigger({
      entry: this.entryFor(provider),
      askedAt: this.openRelistAt.get(provider),
      now,
      automatic,
      endpoint: () => this.endpointOf(provider),
      due: () => this.needsRevalidation(provider)
    });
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
      return Promise.resolve(outcomeFromCache(this.entryFor(provider)));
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
    seedCatalog(this.seeded, gateway, entry);

    const startedAt = this.now();
    const answer = await askListing(gateway);
    const { listed } = answer;
    let { failure } = answer;
    // The answer belongs to a connection that was replaced while it ran (a key
    // arriving after boot): it says nothing about the provider's current state.
    if (this.gatewayOf(provider) !== gateway) {
      return outcomeFromCache(this.entryFor(provider));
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
      recordSuccess(entry, listed, baseUrl, evidence?.etag, finishedAt);
    } else {
      failure ??= new Error(gateway.modelListFailure?.() ?? `No live model list from ${baseUrl}`);
      recordFailure(entry, listed, failure, finishedAt);
      entry.authRejected = rejectedKey(gateway, failure);
    }
    if (live && provider === "lmstudio") {
      await recordNativeListing(gateway, baseUrl, this.deps.fetchImpl);
    }
    this.persist();
    if (live) this.listeners.listedLive(baseUrl);
    this.notify();
    return {
      catalog: live
        ? { models: entry.models, source: "live", fetchedAt: entry.fetchedAt ?? finishedAt }
        : entry.models.length > 0
          ? cachedOf(entry)
          : null,
      error: entry.lastError,
      ...(live ? {} : { failure })
    };
  }

  private persist(): void {
    if (this.deps.cachePath) saveEntries(this.loaded(), this.deps.cachePath);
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
    return this.listeners.onChange(listener);
  }

  /**
   * Called with the server's address after a provider listed live: what a
   * server loaded (its context window above all) may have changed since.
   */
  onLiveListing(listener: (baseUrl: string) => void): () => void {
    return this.listeners.onLiveListing(listener);
  }

  private notify(): void {
    this.listeners.changed(this.statusRows());
  }
}
