import { unknownErrorMessage } from "../utils/unknown-error.js";
import { isLoopbackProviderUrl } from "../models/provider-url-utils.js";
import { fetchGatewayJsonReply } from "./openai-gateway-http.js";
import { modelsFromListing, type GatewayRuntimeConfig } from "./openai-gateway-wire.js";
import type { ProviderHttpError, ProviderModel } from "./openai-provider-types.js";
import type { KnownModelCatalog, ModelCatalogSeed } from "../models/provider-types.js";

interface ModelCache {
  models: ProviderModel[];
  fetchedAt: number;
  /** From a successful `/models` response, not the configured-ids fallback or a seed. */
  live?: true;
  etag?: string;
}

/**
 * How long a failed local `/models` is not asked again.
 * @provenance design
 */
const LOOPBACK_MODEL_FAILURE_CACHE_MS = 30_000;

/** A local server answers at once or not at all; a hosted catalog can be megabytes over a slow link. */
export function modelDiscoveryTimeoutMs(baseUrl: string): number {
  return isLoopbackProviderUrl(baseUrl) ? 2_000 : 15_000;
}

/** One gateway's `/models` listing: its TTL cache, ETag revalidation and failure memory. */
export class GatewayModelCatalog {
  private cache: ModelCache | null = null;
  private failureCacheUntil = 0;
  private lastFailure: string | undefined;
  private lastFailureStatus: number | undefined;

  constructor(
    private readonly config: GatewayRuntimeConfig,
    private readonly authHeaders: () => Record<string, string>,
    private readonly ttlMs: number
  ) {}

  known(): KnownModelCatalog | undefined {
    const cache = this.cache;
    return cache?.live
      ? {
          ids: cache.models.map((m) => m.id),
          fetchedAt: cache.fetchedAt,
          ...(cache.etag ? { etag: cache.etag } : {})
        }
      : undefined;
  }

  seed(seed: ModelCatalogSeed): void {
    if (this.cache !== null) return;
    this.cache = {
      models: seed.models,
      fetchedAt: seed.fetchedAt,
      ...(seed.etag ? { etag: seed.etag } : {})
    };
  }

  failure(): string | undefined {
    return this.lastFailure;
  }

  failureStatus(): number | undefined {
    return this.lastFailure === undefined ? undefined : this.lastFailureStatus;
  }

  private mergeConfigured(remote: ProviderModel[]): ProviderModel[] {
    const seen = new Set<string>();
    const out: ProviderModel[] = [];
    for (const id of this.config.configuredModelIds) {
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ id, object: "model", ownedBy: "azure-deployment" });
    }
    for (const model of remote) {
      if (!model?.id || seen.has(model.id)) continue;
      seen.add(model.id);
      out.push(model);
    }
    return out;
  }

  async list(forceRefresh = false): Promise<ProviderModel[]> {
    const now = Date.now();
    const hasFreshCache = this.cache !== null && now - this.cache.fetchedAt < this.ttlMs;

    if (!forceRefresh && hasFreshCache) {
      return this.cache!.models;
    }
    if (!forceRefresh && this.failureCacheUntil > now) {
      return this.cache?.models ?? [];
    }

    try {
      const reply = await fetchGatewayJsonReply<unknown>(
        this.config,
        this.authHeaders(),
        "/models",
        { method: "GET" },
        modelDiscoveryTimeoutMs(this.config.baseUrl),
        undefined,
        this.cache?.etag
      );

      const unchanged = reply.body === undefined ? this.cache : null;
      const models = unchanged?.models ?? this.mergeConfigured(modelsFromListing(reply.body));
      this.cache = {
        models,
        fetchedAt: now,
        live: true,
        ...(reply.etag ? { etag: reply.etag } : {})
      };
      this.failureCacheUntil = 0;
      this.lastFailure = undefined;
      this.lastFailureStatus = undefined;
      return models;
    } catch (error) {
      this.lastFailure = unknownErrorMessage(error);
      this.lastFailureStatus = (error as ProviderHttpError | null)?.status;
      if (this.cache !== null) {
        return this.cache.models;
      }
      // Azure: configured deployments are enough to pick a model even if /models fails.
      if (this.config.configuredModelIds.length > 0) {
        const models = this.mergeConfigured([]);
        this.cache = { models, fetchedAt: now };
        this.failureCacheUntil = 0;
        return models;
      }
      if (isLoopbackProviderUrl(this.config.baseUrl)) {
        this.failureCacheUntil = Date.now() + LOOPBACK_MODEL_FAILURE_CACHE_MS;
        return [];
      }
      throw error;
    }
  }
}
