/**
 * Cached search answers: on disk below the workspace, in memory only for an
 * incognito chat.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { openHarnessOwnedDirSync } from "../../utils/harness-fs.js";
import { writeFileAtomic } from "../../utils/atomic-write.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { resolveSearchMaxResults, resolveSearchPage } from "./web-search-filters.js";
import type { CacheEntry, SearchCallOptions, SearchResult } from "./web-search-types.js";

/**
 * Searches an incognito chat keeps in memory, oldest dropped first.
 * @provenance cap
 */
const MEMORY_CACHE_MAX_ENTRIES = 64;

export class SearchResultCache {
  private resolvedCacheDir: string | undefined;
  /** Answers of incognito chats: never read from or written to the disk cache. */
  private readonly memoryCache = new Map<string, CacheEntry>();

  constructor(
    private readonly workspaceRoot: string,
    private readonly cacheTtlMs: number
  ) {}

  /** Opened on first use: a refused `.mokun` fails the cache read/write, never the constructor. */
  private get cacheDir(): string {
    this.resolvedCacheDir ??= openHarnessOwnedDirSync(this.workspaceRoot, ".mokun/search-cache");
    return this.resolvedCacheDir;
  }

  get(key: string, options?: { allowExpired?: boolean; incognito?: boolean }): CacheEntry | null {
    if (options?.incognito) {
      const entry = this.memoryCache.get(key);
      const fresh = entry !== undefined && Date.now() - entry.cachedAt <= entry.ttlMs;
      return entry !== undefined && (fresh || options.allowExpired) ? entry : null;
    }
    try {
      const cachePath = path.join(this.cacheDir, `${key}.json`);

      if (!existsSync(cachePath)) return null;

      const raw = readFileSync(cachePath, "utf8");
      const entry = JSON.parse(raw) as CacheEntry;

      if (Date.now() - entry.cachedAt > entry.ttlMs) {
        // Expired entries are kept on disk as the offline/rate-limit fallback
        // (allowExpired) and only replaced by the next successful search.
        return options?.allowExpired ? entry : null;
      }

      return entry;
    } catch (error) {
      noteSuppressedError("web-search-cache.getCachedResult", error, "probe");
      return null;
    }
  }

  put(
    key: string,
    query: string,
    results: SearchResult[],
    filterNote?: string,
    incognito = false
  ): void {
    if (incognito) {
      this.memoryCache.delete(key);
      this.memoryCache.set(key, {
        query,
        results,
        cachedAt: Date.now(),
        ttlMs: this.cacheTtlMs,
        ...(filterNote ? { filterNote } : {})
      });
      while (this.memoryCache.size > MEMORY_CACHE_MAX_ENTRIES) {
        const oldest = this.memoryCache.keys().next().value;
        if (oldest === undefined) break;
        this.memoryCache.delete(oldest);
      }
      return;
    }
    try {
      const cachePath = path.join(this.cacheDir, `${key}.json`);
      const entry: CacheEntry = {
        query,
        results,
        cachedAt: Date.now(),
        ttlMs: this.cacheTtlMs,
        ...(filterNote ? { filterNote } : {})
      };
      writeFileAtomic(cachePath, JSON.stringify(entry), { durable: false });
    } catch (error) {
      // Ignore cache errors
      noteSuppressedError("web-search-cache.cacheResult", error);
    }
  }
}

export function searchCacheKey(
  query: string,
  options: SearchCallOptions,
  defaultMaxResults: number
): string {
  // Different filters must not share a cache slot.
  const optionsSignature = [
    options.kind === "images" ? "images" : "",
    options.recency ?? "",
    options.maxResults !== undefined
      ? `max:${resolveSearchMaxResults(options.maxResults, defaultMaxResults)}`
      : "",
    resolveSearchPage(options.page) > 1 ? `page:${resolveSearchPage(options.page)}` : "",
    ...(options.allowedDomains ?? []),
    ...(options.blockedDomains ?? []).map((d) => `!${d}`),
    options.sourceKind ? `kind:${options.sourceKind}` : "",
    options.similarTo ? `sim:${options.similarTo}` : ""
  ]
    .filter(Boolean)
    .join("+");
  const raw = optionsSignature ? `${query}|${optionsSignature}` : query;
  return createHash("sha256").update(raw).digest("hex").slice(0, 32);
}
