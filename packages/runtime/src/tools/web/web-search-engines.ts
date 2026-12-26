/**
 * The search engines of one query: which backends are tried in which order, and
 * how many of them answered.
 */

import { logRuntimeEvent } from "../../utils/runtime-log.js";
import { searchBrave, searchDuckDuckGo, searchSearXNG } from "./web-search-backends.js";
import { searchExa } from "./web-search-exa.js";
import { runDonsetchSearch } from "./web-donsetch-search.js";
import { filterByRecency, resolveSearchPage } from "./web-search-filters.js";
import { searchBraveImages, searchDuckDuckGoImages } from "./web-search-images.js";
import type { SearchCallOptions, SearchRecency, SearchResult } from "./web-search-types.js";

export type SearchBackend = "duckduckgo" | "brave" | "searxng" | "exa";

export interface SearchEngineConfig {
  backend: SearchBackend;
  braveApiKey: string | undefined;
  searxngBaseUrl: string | undefined;
  exaApiKey: string | undefined;
  /** Try the bundled donsetch consensus search before the standard chain. */
  donsetchFirst: boolean;
}

/** How many engines of one search answered with a result list, and how many did not answer at all. */
export interface EngineTally {
  answered: number;
  failed: number;
}

/**
 * What an empty answer tells the model: whether the engines found nothing or
 * could not be reached, so a rate-limited engine never reads as "no such page".
 */
export function emptySearchNote({ answered, failed }: EngineTally): string {
  if (failed === 0) {
    return "No engine found a result for this query. Try other keywords or a narrower question.";
  }
  const total = answered + failed;
  return `${failed} of ${total} search engines did not answer (rate-limited or blocked) and ${answered} found nothing. This does not show the web has nothing: retry with other keywords, or fetch a page you already know.`;
}

/**
 * Ordered backend chain: the configured backend first, then the keyless
 * fallbacks (Exa, DuckDuckGo). Backends missing their configuration are
 * skipped instead of erroring, so a search NEVER fails because a single
 * backend is down, rate-limited, or unconfigured.
 */
function backendChain(config: SearchEngineConfig): SearchBackend[] {
  const chain: SearchBackend[] = [];
  const push = (backend: SearchBackend): void => {
    if (chain.includes(backend)) return;
    if (backend === "brave" && !config.braveApiKey) return;
    if (backend === "searxng" && !config.searxngBaseUrl) return;
    chain.push(backend);
  };
  push(config.backend);
  push("exa");
  push("duckduckgo");
  return chain;
}

async function runBackend(
  config: SearchEngineConfig,
  backend: SearchBackend,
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
      const results = await searchExa(query, maxResults, config.exaApiKey);
      // Exa's MCP endpoint has no freshness parameter — filter on the
      // returned dates, keeping results whose date is unknown.
      return results && recency ? filterByRecency(results, recency) : results;
    }
    case "brave":
      return await searchBrave(query, maxResults, config.braveApiKey!, recency, page);
    case "searxng":
      return await searchSearXNG(query, maxResults, config.searxngBaseUrl!, recency, page);
    default:
      return await searchDuckDuckGo(query, maxResults, recency, page);
  }
}

/**
 * The web backends in order until one answers; the donsetch consensus search
 * leads when opted in. `results: null` = every backend tried failed to
 * answer, as opposed to `[]` = a backend answered with no hits.
 */
async function webResults(
  config: SearchEngineConfig,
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
  if (config.donsetchFirst) take("donsetch", await runDonsetchSearch(query, maxResults));
  for (const backend of backendChain(config)) {
    if (results !== null && (results as SearchResult[]).length > 0) break;
    take(backend, await runBackend(config, backend, query, maxResults, recency, page));
  }
  return { results, tally };
}

export interface GatheredSearch {
  results: SearchResult[];
  /** Every backend tried failed to answer. */
  unreachable: boolean;
  tally: EngineTally;
  notes: string[];
}

/** The unfiltered results of one query, from the image engines or the web chain. */
export async function gatherSearchResults(
  config: SearchEngineConfig,
  query: string,
  options: SearchCallOptions,
  maxResults: number
): Promise<GatheredSearch> {
  let results: SearchResult[] = [];
  let unreachable = false;
  let tally: EngineTally = { answered: 0, failed: 0 };
  const notes: string[] = [];
  const recency = options.recency;
  const page = resolveSearchPage(options.page);

  if (options.kind === "images") {
    // Image search: Brave images when a key is configured, DuckDuckGo
    // images otherwise. Results carry direct imageUrl/thumbnailUrl fields
    // for the inline chat gallery.
    results = config.braveApiKey
      ? await searchBraveImages(query, maxResults, config.braveApiKey)
      : [];
    if (results.length === 0) {
      results = await searchDuckDuckGoImages(query, maxResults);
    }
  } else {
    const searched = await webResults(config, query, maxResults, recency, page);
    tally = searched.tally;
    unreachable = searched.results === null;
    results = searched.results ?? [];
    if (results.length === 0 && recency && !unreachable) {
      results = (await webResults(config, query, maxResults, undefined, page)).results ?? [];
      if (results.length > 0) {
        notes.push(
          `recency "${recency}" found nothing in that window, so these results are not limited to it`
        );
      }
    }
  }

  return { results, unreachable, tally, notes };
}
