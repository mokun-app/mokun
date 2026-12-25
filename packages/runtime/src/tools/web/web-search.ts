/**
 * Web search capability for the agent.
 *
 * Provides internet search via multiple backends (DuckDuckGo, Brave, SearXNG).
 * Results are cached locally and can be promoted to DocSync cache.
 *
 * Implementation is split by domain across sibling modules; this file keeps
 * the WebSearch service class (cache + backend orchestration + fetchUrl) and
 * re-exports the public surface so `@mokun/runtime` and existing imports of
 * "./web-search.js" stay stable.
 */

import {
  currentHopAdmission,
  toolCallAborted,
  toolCallTimeoutSignal
} from "../../utils/tool-call-context.js";
import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";

import { htmlToMarkdown, extractTitle } from "../../utils/html-to-markdown.js";
import { searchBrave, searchDuckDuckGo, searchSearXNG } from "./web-search-backends.js";
import { searchExa } from "./web-search-exa.js";
import { excerptSearchResults } from "./web-search-excerpt.js";
import { runDonsetchSearch } from "../definitions/handlers/web-donsetch-search.js";
import {
  applySearchFilters,
  filterByRecency,
  rankSimilarTo,
  resolveSearchMaxResults,
  resolveSearchPage
} from "./web-search-filters.js";
import { webFetchPageMeta } from "./web-fetch-result.js";
import { declaredIconHrefs } from "../page-declared-icons.js";
import { searchBraveImages, searchDuckDuckGoImages } from "./web-search-images.js";
import {
  extractPdfResponse,
  FETCH_READ_MAX_CHARS,
  HTML_CONVERT_MAX_CHARS,
  formatHtmlSkeleton,
  looksLikeJsShell,
  looksLikeThinMarkdown,
  readBodyPrefix,
  TEXT_BODY_MAX_BYTES
} from "./web-search-page-fetch.js";
import { isFetchRefusal, safeFetch, validateFetchUrl } from "./web-search-ssrf.js";
import type {
  CacheEntry,
  SearchCallOptions,
  SearchRecency,
  SearchResult,
  WebFetchResult,
  WebSearchOptions,
  WebSearchResult
} from "./web-search-types.js";
import {
  describeNetworkError,
  networkErrorCode,
  noteSuppressedError,
  unknownErrorMessage
} from "../../utils/unknown-error.js";
import { openHarnessOwnedDirSync } from "../../utils/harness-fs.js";
import { writeFileAtomic } from "../../utils/atomic-write.js";
import { logRuntimeEvent } from "../../utils/runtime-log.js";

import { truncate } from "../../utils/text-utils.js";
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
 * Searches an incognito chat keeps in memory, oldest dropped first.
 * @provenance cap
 */
const MEMORY_CACHE_MAX_ENTRIES = 64;

/** How many engines of one search answered with a result list, and how many did not answer at all. */
interface EngineTally {
  answered: number;
  failed: number;
}

/**
 * What an empty answer tells the model: whether the engines found nothing or
 * could not be reached, so a rate-limited engine never reads as "no such page".
 */
function emptySearchNote({ answered, failed }: EngineTally): string {
  if (failed === 0) {
    return "No engine found a result for this query. Try other keywords or a narrower question.";
  }
  const total = answered + failed;
  return `${failed} of ${total} search engines did not answer (rate-limited or blocked) and ${answered} found nothing. This does not show the web has nothing: retry with other keywords, or fetch a page you already know.`;
}

/**
 * Pause before the second and third attempt of a page fetch: doubling from a quarter second
 * gives a transient failure time to clear without making a hard failure wait long.
 * @provenance design
 */
const FETCH_RETRY_DELAYS_MS = [250, 500] as const;

export class WebSearch {
  private readonly workspaceRoot: string;
  private resolvedCacheDir: string | undefined;
  private readonly maxResults: number;
  private readonly cacheTtlMs: number;
  private readonly backend: "duckduckgo" | "brave" | "searxng" | "exa";
  private readonly braveApiKey: string | undefined;
  private readonly searxngBaseUrl: string | undefined;
  private readonly exaApiKey: string | undefined;
  /** Try the bundled donsetch consensus search before the standard chain. */
  private readonly donsetchFirst: boolean;
  private readonly inFlightSearches = new Map<string, Promise<WebSearchResult>>();
  /** Answers of incognito chats: never read from or written to the disk cache. */
  private readonly memoryCache = new Map<string, CacheEntry>();

  constructor(options: WebSearchOptions) {
    this.maxResults = options.maxResults ?? 10;
    this.cacheTtlMs = (options.cacheTtlHours ?? 24) * 60 * 60 * 1000;
    this.exaApiKey = options.exaApiKey;
    // Default backend is Exa: neural search, works WITHOUT an API key, and
    // beats the DuckDuckGo HTML scrape on result quality and stability. An
    // explicitly configured backend is respected; everything else falls back
    // through the keyless chain (see backendChain).
    this.backend = options.exaEnabled || options.exaApiKey ? "exa" : (options.backend ?? "exa");
    this.braveApiKey = options.braveApiKey;
    this.searxngBaseUrl = options.searxngBaseUrl;
    this.donsetchFirst = options.donsetchSearch === true;
    this.workspaceRoot = options.workspaceRoot;
  }

  /** Opened on first use: a refused `.mokun` fails the cache read/write, never the constructor. */
  private get cacheDir(): string {
    this.resolvedCacheDir ??= openHarnessOwnedDirSync(this.workspaceRoot, ".mokun/search-cache");
    return this.resolvedCacheDir;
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
      const cacheKey = this.queryToCacheKey(query, options);
      const cached = this.getCachedResult(cacheKey, { incognito: options.incognito === true });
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

  /**
   * Ordered backend chain: the configured backend first, then the keyless
   * fallbacks (Exa, DuckDuckGo). Backends missing their configuration are
   * skipped instead of erroring, so a search NEVER fails because a single
   * backend is down, rate-limited, or unconfigured.
   */
  private backendChain(): Array<"exa" | "brave" | "searxng" | "duckduckgo"> {
    const chain: Array<"exa" | "brave" | "searxng" | "duckduckgo"> = [];
    const push = (backend: "exa" | "brave" | "searxng" | "duckduckgo"): void => {
      if (chain.includes(backend)) return;
      if (backend === "brave" && !this.braveApiKey) return;
      if (backend === "searxng" && !this.searxngBaseUrl) return;
      chain.push(backend);
    };
    push(this.backend);
    push("exa");
    push("duckduckgo");
    return chain;
  }

  private async runBackend(
    backend: "exa" | "brave" | "searxng" | "duckduckgo",
    query: string,
    maxResults: number,
    recency: SearchRecency | undefined,
    page: number
  ): Promise<SearchResult[] | null> {
    switch (backend) {
      case "exa": {
        // Exa's MCP endpoint has no offset — decline so the chain can
        // fail over to a paginating backend (Brave / SearXNG / DDG).
        if (page > 1) return null;
        const results = await searchExa(query, maxResults, this.exaApiKey);
        // Exa's MCP endpoint has no freshness parameter — filter on the
        // returned dates, keeping results whose date is unknown.
        return results && recency ? filterByRecency(results, recency) : results;
      }
      case "brave":
        return await searchBrave(query, maxResults, this.braveApiKey!, recency, page);
      case "searxng":
        return await searchSearXNG(query, maxResults, this.searxngBaseUrl!, recency, page);
      default:
        return await searchDuckDuckGo(query, maxResults, recency, page);
    }
  }

  private async searchUncached(
    query: string,
    options: SearchCallOptions,
    cacheKey: string
  ): Promise<WebSearchResult> {
    let results: SearchResult[] = [];
    let unreachable = false;
    let tally: EngineTally = { answered: 0, failed: 0 };
    const notes: string[] = [];
    const recency = options.recency;
    const maxResults = resolveSearchMaxResults(options.maxResults, this.maxResults);
    const page = resolveSearchPage(options.page);

    if (options.kind === "images") {
      // Image search: Brave images when a key is configured, DuckDuckGo
      // images otherwise. Results carry direct imageUrl/thumbnailUrl fields
      // for the inline chat gallery.
      results = this.braveApiKey
        ? await searchBraveImages(query, maxResults, this.braveApiKey)
        : [];
      if (results.length === 0) {
        results = await searchDuckDuckGoImages(query, maxResults);
      }
    } else {
      const searched = await this.webResults(query, maxResults, recency, page);
      tally = searched.tally;
      unreachable = searched.results === null;
      results = searched.results ?? [];
      if (results.length === 0 && recency && !unreachable) {
        results = (await this.webResults(query, maxResults, undefined, page)).results ?? [];
        if (results.length > 0) {
          notes.push(
            `recency "${recency}" found nothing in that window, so these results are not limited to it`
          );
        }
      }
    }

    const filtered = applySearchFilters(results, options);
    results = rankSimilarTo(filtered.results, options.similarTo);
    notes.push(...filtered.notes);
    const filterNote = notes.length > 0 ? notes.join("; ") : undefined;
    results = excerptSearchResults(results, query);

    if (results.length > 0) {
      this.cacheResult(cacheKey, query, results, filterNote, options.incognito === true);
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
    const stale = this.getCachedResult(cacheKey, {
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
   * The web backends in order until one answers; the donsetch consensus search
   * leads when opted in. `results: null` = every backend tried failed to
   * answer, as opposed to `[]` = a backend answered with no hits.
   */
  private async webResults(
    query: string,
    maxResults: number,
    recency: SearchRecency | undefined,
    page: number
  ): Promise<{ results: SearchResult[] | null; tally: EngineTally }> {
    const tally: EngineTally = { answered: 0, failed: 0 };
    let results: SearchResult[] | null = null;
    const take = (engine: string, answered: SearchResult[] | null): void => {
      if (answered === null) {
        tally.failed += 1;
        logRuntimeEvent("web-search", "engine did not answer", { engine });
        return;
      }
      tally.answered += 1;
      if (answered.length === 0) logRuntimeEvent("web-search", "engine found nothing", { engine });
      results = answered;
    };
    // donsetch runs first when opted in (settings.donsetchSearch): keyless
    // multi-engine consensus + local semantic rerank. Empty/null falls
    // through to the standard keyless chain below — never a dead end.
    if (this.donsetchFirst) take("donsetch", await runDonsetchSearch(query, maxResults));
    for (const backend of this.backendChain()) {
      if (results !== null && (results as SearchResult[]).length > 0) break;
      take(backend, await this.runBackend(backend, query, maxResults, recency, page));
    }
    return { results, tally };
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
        return await this.fetchUrlOnce(url, extraHeaders);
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

  private async fetchUrlOnce(
    url: string,
    extraHeaders?: Record<string, string>
  ): Promise<WebFetchResult> {
    const { response, requestedUrl, finalUrl } = await safeFetch(
      url,
      {
        headers: {
          "User-Agent": "Mokun/1.0 (Agent Content Fetcher)",
          Accept: "text/markdown,text/html,application/json,application/pdf,*/*",
          ...(extraHeaders ?? {})
        },
        signal: toolCallTimeoutSignal(20_000)
      },
      currentHopAdmission()
    );

    const resolvedMeta = webFetchPageMeta({ requestedUrl, finalUrl });

    if (!response.ok) {
      // 4xx won't improve on retry; surface immediately. 5xx throws to retry.
      if (response.status >= 500) {
        throw new Error(
          `HTTP ${response.status}${response.statusText ? `: ${response.statusText}` : ""}`
        );
      }
      return {
        success: false,
        error: `HTTP ${response.status}${response.statusText ? `: ${response.statusText}` : ""}`,
        ...resolvedMeta
      };
    }

    const contentType = (response.headers.get("content-type") || "").toLowerCase();

    if (contentType.includes("application/json")) {
      const body = await decodeResponseText(response, contentType);
      return {
        success: true,
        content: prettyJson(body).slice(0, FETCH_READ_MAX_CHARS),
        ...resolvedMeta
      };
    }

    if (contentType.includes("application/pdf")) {
      const pdf = await extractPdfResponse(response, finalUrl);
      return { ...pdf, ...resolvedMeta };
    }

    if (contentType.includes("text/markdown") || contentType.includes("text/plain")) {
      const text = await decodeResponseText(response, contentType);
      return {
        success: true,
        content: truncate(text.trim(), FETCH_READ_MAX_CHARS, ""),
        ...resolvedMeta
      };
    }

    // Cap the converter's input: only the first FETCH_READ_MAX_CHARS of OUTPUT survive
    // anyway, and regex passes over multi-megabyte pages are pure waste.
    const html = (await decodeResponseText(response, contentType)).slice(0, HTML_CONVERT_MAX_CHARS);
    let markdown = htmlToMarkdown(html, { baseUrl: finalUrl, article: true });
    // Pages whose body doesn't start with a heading still benefit from one.
    const title = extractTitle(html);
    if (title && !markdown.startsWith("#")) {
      markdown = `# ${title}\n\n${markdown}`;
    }
    markdown = markdown.slice(0, FETCH_READ_MAX_CHARS);
    // Appended AFTER the cap so the advisory can never be truncated away.
    const jsShell = looksLikeJsShell(html, markdown);
    const thinMarkdown = looksLikeThinMarkdown(html, markdown);
    if (jsShell) {
      markdown += `\n\n[note: this page appears to be JavaScript-rendered — the static HTML contains almost no readable content. Retry with web_fetch render_javascript:true (Crawl4AI when installed), or a browser MCP.]`;
    }
    if (thinMarkdown) {
      markdown += `\n\n${formatHtmlSkeleton(html)}`;
    }
    const icons = declaredIconHrefs(html, finalUrl);
    return {
      success: true,
      content: markdown,
      ...resolvedMeta,
      ...(icons.length > 0 ? { icons } : {})
    };
  }

  private getCachedResult(
    key: string,
    options?: { allowExpired?: boolean; incognito?: boolean }
  ): CacheEntry | null {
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
      noteSuppressedError("web-search.getCachedResult", error, "probe");
      return null;
    }
  }

  private cacheResult(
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
      noteSuppressedError("web-search.cacheResult", error);
    }
  }

  private queryToCacheKey(query: string, options: SearchCallOptions = {}): string {
    // Different filters must not share a cache slot.
    const optionsSignature = [
      options.kind === "images" ? "images" : "",
      options.recency ?? "",
      options.maxResults !== undefined
        ? `max:${resolveSearchMaxResults(options.maxResults, this.maxResults)}`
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
}

/** JSON indented for reading; a body cut at the download cap or malformed stays as sent. */
function prettyJson(body: string): string {
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch (error) {
    noteSuppressedError("web-search.prettyJson", error, "probe");
    return body;
  }
}

/**
 * Body text in the page's own charset. `Response.text()` always decodes
 * UTF-8, so Shift_JIS / EUC-JP / GBK / Big5 / windows-1251 pages came back
 * garbled. Charset from Content-Type, else an HTML <meta charset>, else UTF-8.
 */
export async function decodeResponseText(response: Response, contentType: string): Promise<string> {
  const bytes = await readBodyPrefix(response, TEXT_BODY_MAX_BYTES);
  const declared =
    /charset\s*=\s*["']?([\w.:-]+)/i.exec(contentType)?.[1] ??
    /<meta[^>]+charset\s*=\s*["']?([\w.:-]+)/i.exec(
      bytes.subarray(0, 4096).toString("latin1")
    )?.[1];
  const label = declared?.toLowerCase();
  if (label && label !== "utf-8" && label !== "utf8") {
    try {
      return new TextDecoder(label as ConstructorParameters<typeof TextDecoder>[0]).decode(bytes);
    } catch (error) {
      noteSuppressedError("web-search.decodeResponseText", error, "probe");
    }
  }
  return new TextDecoder("utf-8").decode(bytes);
}
