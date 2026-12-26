import { parseToonTables } from "../../../agent/presentation/formatters/toon-formatters.js";
import { type WebFetchPageResult, webFetchErrorPage } from "../../web/web-fetch-result.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";

const PREFETCH_TOP_N = 3;
export const PREFETCH_BATCH_TOTAL_MAX = 6;
/**
 * The cache is the "already read in this run" memory of the web stack, so it
 * must outlive a whole deep_research run plus the synthesis after it (measured
 * 6 min for 4 rounds; up to 10 rounds) and hold every page one run may read
 * (`DEEP_RESEARCH_MAX_TOTAL_FETCHES`, pinned in the test). A 5-min / 24-entry
 * cache expires or evicts the run's early sources before the model's
 * follow-up reads, which then go live.
 * @provenance measured
 */
export const PREFETCH_CACHE_TTL_MS = 20 * 60 * 1000;
export const PREFETCH_CACHE_MAX = 64; // @provenance design holds every page of one deep_research run (test pins it at or above its fetch cap)

const prefetchCache = new Map<string, { page: WebFetchPageResult; at: number }>();
const prefetchInFlight = new Map<string, Promise<WebFetchPageResult>>();

function prefetchCacheKey(workspaceRoot: string, url: string): string {
  return `${workspaceRoot}\0${url}`;
}

function isErrorPage(page: WebFetchPageResult): boolean {
  return page.failure !== undefined;
}

function prefetchCacheGet(workspaceRoot: string, url: string): WebFetchPageResult | null {
  const key = prefetchCacheKey(workspaceRoot, url);
  const hit = prefetchCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > PREFETCH_CACHE_TTL_MS) {
    prefetchCache.delete(key);
    return null;
  }
  // Recency for eviction only — the TTL still counts from the fetch.
  prefetchCache.delete(key);
  prefetchCache.set(key, hit);
  return hit.page;
}

/**
 * A cached page an escalation engine already rendered. Engine renders are the
 * expensive reads (seconds each) and sit above the static fetch, so the static
 * cache alone never saw them.
 */
export function cachedRenderedPage(workspaceRoot: string, url: string): WebFetchPageResult | null {
  const page = prefetchCacheGet(workspaceRoot, url);
  return page?.engine ? page : null;
}

/** Remember a fully resolved (possibly engine-rendered) page for later reads. */
export function rememberFetchedPage(
  workspaceRoot: string,
  url: string,
  page: WebFetchPageResult
): void {
  prefetchCacheSet(workspaceRoot, url, page);
}

/** Test seam: forget every cached and in-flight page. */
export function resetPrefetchCacheForTests(): void {
  prefetchCache.clear();
  prefetchInFlight.clear();
}

function prefetchCacheSet(workspaceRoot: string, url: string, page: WebFetchPageResult): void {
  if (!page.content || isErrorPage(page)) return;
  const key = prefetchCacheKey(workspaceRoot, url);
  prefetchCache.delete(key);
  prefetchCache.set(key, { page, at: Date.now() });
  // When a URL redirects, also cache under the final URL so repeated research
  // does not re-hit a dead alias.
  if (page.redirected) {
    const canonicalKey = prefetchCacheKey(workspaceRoot, page.finalUrl);
    prefetchCache.set(canonicalKey, { page, at: Date.now() });
  }
  while (prefetchCache.size > PREFETCH_CACHE_MAX) {
    const oldest = prefetchCache.keys().next().value;
    if (oldest === undefined) break;
    prefetchCache.delete(oldest);
  }
}

export function extractSearchResultUrls(searchResult: string): string[] {
  try {
    const parsed = JSON.parse(searchResult) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((entry) =>
        entry && typeof entry === "object" && typeof (entry as { url?: unknown }).url === "string"
          ? (entry as { url: string }).url
          : ""
      )
      .filter((url) => url.startsWith("http"));
  } catch {
    // TOON tables (the model-context TOON setting) are read through the one
    // decoder — a URL regex cannot know the cell delimiter.
    const tableUrls = parseToonTables(searchResult)
      .flatMap((table) => table.rows.map((row) => row.url ?? ""))
      .filter((url) => url.startsWith("http"));
    if (tableUrls.length > 0) return Array.from(new Set(tableUrls));
    // Prose results still contain plain URLs. Commas are legal inside URLs, so
    // keep them and only strip trailing punctuation that is almost certainly
    // serialization syntax.
    const urls = (searchResult.match(/https?:\/\/[^\s"|\t]+/g) ?? []).map((url) =>
      url.replace(/[),.;'\]]+$/, "")
    );
    return Array.from(new Set(urls));
  }
}

export function schedulePrefetch(
  workspaceRoot: string,
  urls: string[],
  fetchUrl: (url: string) => Promise<WebFetchPageResult>,
  maxUrls = PREFETCH_TOP_N
): void {
  for (const url of urls.slice(0, maxUrls)) {
    const cacheKey = prefetchCacheKey(workspaceRoot, url);
    if (prefetchCacheGet(workspaceRoot, url) !== null || prefetchInFlight.has(cacheKey)) continue;
    const task = fetchUrl(url)
      .then((page) => {
        prefetchCacheSet(workspaceRoot, url, page);
        prefetchInFlight.delete(cacheKey);
        return page;
      })
      .catch((error: unknown) => {
        noteSuppressedError("web-prefetch-cache.schedulePrefetch", error, "probe");
        prefetchInFlight.delete(cacheKey);
        return webFetchErrorPage(url, "prefetch failed");
      });
    prefetchInFlight.set(cacheKey, task);
  }
}

export async function fetchWithPrefetchCache(
  workspaceRoot: string,
  url: string,
  fetchUrl: (url: string) => Promise<WebFetchPageResult>,
  options?: { skipCache?: boolean }
): Promise<WebFetchPageResult> {
  if (options?.skipCache) {
    return fetchUrl(url);
  }
  const cacheKey = prefetchCacheKey(workspaceRoot, url);
  const cached = prefetchCacheGet(workspaceRoot, url);
  if (cached) return cached;
  const inflight = prefetchInFlight.get(cacheKey);
  if (inflight) {
    const page = await inflight;
    if (page.content && !isErrorPage(page)) return page;
  }
  const page = await fetchUrl(url);
  prefetchCacheSet(workspaceRoot, url, page);
  return page;
}
