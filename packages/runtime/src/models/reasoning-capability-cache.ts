/** The reasoning capability of every (endpoint, model) asked about, kept in memory. */

import {
  fetchReasoningCapabilities,
  type ReasoningCapability
} from "./lmstudio-reasoning-capabilities.js";
import type { ModelListingSource } from "./model-listing-facts.js";
import { resolveEndpointDialect } from "./request-context-identity.js";
import type { FetchLike } from "./serving-metadata-probe.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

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
        noteSuppressedError("reasoning-capability-cache.onChange", error, "best-effort");
      }
    }
  }
}
