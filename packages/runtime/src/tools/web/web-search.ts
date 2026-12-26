/**
 * Web search capability for the agent.
 *
 * Provides internet search via multiple backends (DuckDuckGo, Brave, SearXNG).
 * Results are cached locally and can be promoted to DocSync cache.
 *
 * Implementation is split by domain across sibling modules; this file keeps
 * the WebSearch service class (cached search and fetchUrl retries) and
 * re-exports the public surface so `@mokun/runtime` and existing imports of
 * "./web-search.js" stay stable.
 */

import { toolCallAborted } from "../../utils/tool-call-context.js";

import { excerptSearchResults } from "./web-search-excerpt.js";
import {
  applySearchFilters,
  rankSimilarTo,
  resolveSearchMaxResults
} from "./web-search-filters.js";
import { webFetchPageMeta } from "./web-fetch-result.js";
import { fetchPageOnce } from "./web-fetch-page.js";
import { searchCacheKey, SearchResultCache } from "./web-search-cache.js";
import {
  emptySearchNote,
  gatherSearchResults,
  type SearchEngineConfig
} from "./web-search-engines.js";
import { isFetchRefusal, validateFetchUrl } from "./web-search-ssrf.js";
import type {
  SearchCallOptions,
  WebFetchResult,
  WebSearchOptions,
  WebSearchResult
} from "./web-search-types.js";
import {
  describeNetworkError,
  networkErrorCode,
  unknownErrorMessage
} from "../../utils/unknown-error.js";

export type {
  CacheEntry,
  SearchCallOptions,
  SearchRecency,
  SearchResult,
  WebFetchResult,
  WebSearchOptions,
  WebSearchResult
} from "./web-search-types.js";
export { decodeDuckDuckGoUrl } from "./web-search-backends.js";
export { parseExaResults } from "./web-search-exa.js";
export {
  filterByDomains,
  filterByRecency,
  filterBySourceKind,
  rankSimilarTo,
  resolveSearchPage
} from "./web-search-filters.js";
export {
  looksLikeJsShell,
  looksLikeThinMarkdown,
  formatHtmlSkeleton
} from "./web-search-page-fetch.js";
export {
  blockedIpReason,
  MAX_REDIRECT_HOPS,
  safeFetch,
  validateFetchUrl
} from "./web-search-ssrf.js";
export { createWebSearchToolDefinitions } from "./web-search-tool-definitions.js";

// ---------------------------------------------------------------------------
// WebSearch — main service class
// ---------------------------------------------------------------------------

/**
 * Pause before the second and third attempt of a page fetch: doubling from a quarter second
 * gives a transient failure time to clear without making a hard failure wait long.
 * @provenance design
 */
const FETCH_RETRY_DELAYS_MS = [250, 500] as const;

export class WebSearch {
  private readonly maxResults: number;
  private readonly engines: SearchEngineConfig;
  private readonly cache: SearchResultCache;
  private readonly inFlightSearches = new Map<string, Promise<WebSearchResult>>();

  constructor(options: WebSearchOptions) {
    this.maxResults = options.maxResults ?? 10;
    this.engines = {
      // Default backend is Exa: neural search, works WITHOUT an API key, and
      // beats the DuckDuckGo HTML scrape on result quality and stability. An
      // explicitly configured backend is respected; everything else falls back
      // through the keyless chain (see backendChain).
      backend: options.exaEnabled || options.exaApiKey ? "exa" : (options.backend ?? "exa"),
      braveApiKey: options.braveApiKey,
      searxngBaseUrl: options.searxngBaseUrl,
      exaApiKey: options.exaApiKey,
      donsetchFirst: options.donsetchSearch === true
    };
    this.cache = new SearchResultCache(
      options.workspaceRoot,
      (options.cacheTtlHours ?? 24) * 60 * 60 * 1000
    );
  }

  /** Search the web for a query. Uses cache when available and fresh. */
  async search(query: string, options: SearchCallOptions = {}): Promise<WebSearchResult> {
    const result = await this.searchResolved(query, options);
    if (result.filterNote) options.onFilterNote?.(result.filterNote);
    return result;
  }

  private async searchResolved(
    query: string,
    options: SearchCallOptions
  ): Promise<WebSearchResult> {
    try {
      const cacheKey = searchCacheKey(query, options, this.maxResults);
      const cached = this.cache.get(cacheKey, { incognito: options.incognito === true });
      if (cached) {
        return {
          success: true,
          results: excerptSearchResults(
            cached.results.map((r) => ({ ...r, source: "cache" as const })),
            query
          ),
          totalResults: cached.results.length,
          query,
          ...(cached.filterNote ? { filterNote: cached.filterNote } : {})
        };
      }

      const inFlight = this.inFlightSearches.get(cacheKey);
      if (inFlight) return await inFlight;

      const task = this.searchUncached(query, options, cacheKey);
      this.inFlightSearches.set(cacheKey, task);
      try {
        return await task;
      } finally {
        this.inFlightSearches.delete(cacheKey);
      }
    } catch (error) {
      const msg = unknownErrorMessage(error, "Unknown search error");
      return { success: false, error: `Web search failed: ${msg}` };
    }
  }

  private async searchUncached(
    query: string,
    options: SearchCallOptions,
    cacheKey: string
  ): Promise<WebSearchResult> {
    const maxResults = resolveSearchMaxResults(options.maxResults, this.maxResults);
    const gathered = await gatherSearchResults(this.engines, query, options, maxResults);
    const { unreachable, tally, notes } = gathered;

    const filtered = applySearchFilters(gathered.results, options);
    let results = rankSimilarTo(filtered.results, options.similarTo);
    notes.push(...filtered.notes);
    const filterNote = notes.length > 0 ? notes.join("; ") : undefined;
    results = excerptSearchResults(results, query);

    if (results.length > 0) {
      this.cache.put(cacheKey, query, results, filterNote, options.incognito === true);
      return {
        success: true,
        results,
        totalResults: results.length,
        query,
        ...(filterNote ? { filterNote } : {})
      };
    }

    // Every backend came back empty (offline, rate-limited, captcha…): a
    // stale cache entry for the same query beats returning nothing.
    const stale = this.cache.get(cacheKey, {
      allowExpired: true,
      incognito: options.incognito === true
    });
    if (stale && stale.results.length > 0) {
      return {
        success: true,
        results: excerptSearchResults(
          stale.results.map((r) => ({ ...r, source: "cache" as const })),
          query
        ),
        totalResults: stale.results.length,
        query
      };
    }

    if (unreachable) {
      return {
        success: false,
        error:
          "Web search failed: no search backend answered (offline, rate-limited or blocked). This says nothing about whether results exist."
      };
    }
    return {
      success: true,
      results,
      totalResults: 0,
      query,
      emptyNote: emptySearchNote(tally)
    };
  }

  /**
   * Fetch and return the content of a URL as Markdown.
   *
   * Negotiates `text/markdown` first (servers supporting the Markdown for
   * Agents convention return it directly, skipping HTML conversion), converts
   * HTML to structured Markdown otherwise, extracts text from PDFs, and
   * retries on transient network failures and 5xx (3 attempts, backoff).
   */
  async fetchUrl(url: string, extraHeaders?: Record<string, string>): Promise<WebFetchResult> {
    const validation = validateFetchUrl(url);
    if (!validation.ok) {
      const meta = webFetchPageMeta({ requestedUrl: url, finalUrl: url });
      return { success: false, error: validation.reason, ...meta };
    }

    let lastError = "Unknown fetch error";
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await fetchPageOnce(url, extraHeaders);
      } catch (error) {
        lastError = describeNetworkError(error);
        // Blocked redirects, bad URLs and names that do not exist won't improve on retry; a cancelled call never retries.
        if (isFetchRefusal(error) || networkErrorCode(error) === "ENOTFOUND" || toolCallAborted()) {
          break;
        }
        if (attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, FETCH_RETRY_DELAYS_MS[attempt]));
        }
      }
    }
    const meta = webFetchPageMeta({ requestedUrl: url, finalUrl: url });
    return { success: false, error: `URL fetch failed: ${lastError}`, ...meta };
  }
}
