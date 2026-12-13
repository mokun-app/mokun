import {
  fetchContextWindow,
  isProvisionalContextWindow,
  type DiscoveredContextWindow
} from "./context-window-discovery.js";
import type { FetchLike, ProbeHeaders } from "./serving-metadata-probe.js";
import { providerServerRoot } from "../provider/provider-url-utils.js";
import type { ModelListingSource } from "./model-listing-facts.js";
import { noteSuppressedError, toError } from "../utils/unknown-error.js";

/**
 * Settles with `promise`, or with `fallback` once `ms` passed. The promise keeps
 * running; a failure after the deadline has no caller left and is noted instead.
 */
function settleWithin<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let waiting = true;
    const timer = setTimeout(() => {
      waiting = false;
      resolve(fallback);
    }, ms);
    timer.unref?.();
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        if (waiting) reject(toError(error));
        else noteSuppressedError("context-window-cache.late-probe", error);
      }
    );
  });
}

/** Per-(baseUrl, model) cache with TTL, mirroring `ReasoningCapabilityCache`. */
export class ContextWindowCache {
  private readonly entries = new Map<string, DiscoveredContextWindow>();
  private readonly attemptedAt = new Map<string, number>();
  private readonly inflight = new Map<string, Promise<DiscoveredContextWindow | undefined>>();

  /** `listing`: where the `/models` facts come from before a fetch is made. */
  constructor(
    private readonly ttlMs = 5 * 60_000,
    private readonly failureTtlMs = 60_000,
    private readonly listing?: ModelListingSource
  ) {}

  private static key(baseUrl: string, modelId: string): string {
    return `${providerServerRoot(baseUrl)}::${modelId}`;
  }

  /** Cached value only — never triggers I/O, safe on the request hot path. */
  get(baseUrl: string, modelId: string): DiscoveredContextWindow | undefined {
    return this.entries.get(ContextWindowCache.key(baseUrl, modelId));
  }

  /**
   * Probe unless a fresh result or a recent failure says otherwise; a
   * provisional plan is never fresh, so the first call after the model loaded
   * reads the real window. With
   * `waitMs` the caller stops waiting after that long and gets the cached value
   * (possibly stale, possibly none); the probe keeps running and stores its
   * result for the next `get`.
   */
  async refresh(
    baseUrl: string,
    modelId: string,
    options?: {
      fetchImpl?: FetchLike;
      force?: boolean;
      headers?: ProbeHeaders;
      waitMs?: number;
      /** Session provider: tells the probe whether the endpoint is a local stack. */
      provider?: string;
    }
  ): Promise<DiscoveredContextWindow | undefined> {
    const key = ContextWindowCache.key(baseUrl, modelId);
    const existing = this.entries.get(key);
    const lastAttempt = this.attemptedAt.get(key) ?? 0;
    const age = Date.now() - lastAttempt;
    if (!options?.force) {
      if (existing && age < this.ttlMs && !isProvisionalContextWindow(existing)) return existing;
      if (!existing && age < this.failureTtlMs) return undefined;
    }

    const probe = this.inflight.get(key) ?? this.startProbe(key, baseUrl, modelId, options);
    return options?.waitMs === undefined ? probe : settleWithin(probe, options.waitMs, existing);
  }

  private startProbe(
    key: string,
    baseUrl: string,
    modelId: string,
    options:
      | { fetchImpl?: FetchLike; force?: boolean; headers?: ProbeHeaders; provider?: string }
      | undefined
  ): Promise<DiscoveredContextWindow | undefined> {
    const probe = (async () => {
      this.attemptedAt.set(key, Date.now());
      const discovered = await fetchContextWindow(baseUrl, modelId, {
        ...(options?.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
        ...(options?.headers ? { headers: options.headers } : {}),
        ...(options?.provider ? { provider: options.provider } : {}),
        // A forced re-probe (the server rejected the prompt size) wants live data.
        ...(this.listing && !options?.force ? { listing: this.listing } : {})
      });
      if (discovered) this.entries.set(key, discovered);
      // A forced probe asks the server now: one that no longer answers (stopped,
      // model unloaded) cannot vouch for the window it reported before.
      else if (options?.force) this.entries.delete(key);
      return discovered;
    })().finally(() => {
      this.inflight.delete(key);
    });

    this.inflight.set(key, probe);
    return probe;
  }

  /**
   * Forgets what was learned about one server (or one model on it), so the
   * next lookup probes again: its provider listed live, which is when a model
   * has been reloaded with another context.
   */
  invalidate(baseUrl: string, modelId?: string): void {
    const prefix = `${providerServerRoot(baseUrl)}::`;
    for (const key of [...this.entries.keys(), ...this.attemptedAt.keys()]) {
      if (key.startsWith(prefix) && (modelId === undefined || key === `${prefix}${modelId}`)) {
        this.entries.delete(key);
        this.attemptedAt.delete(key);
      }
    }
  }

  clear(): void {
    this.entries.clear();
    this.attemptedAt.clear();
  }
}
