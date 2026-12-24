/**
 * Text web search backends (DuckDuckGo HTML scrape, Brave API, SearXNG API).
 * Each returns `null` when the backend could not answer (transport error,
 * non-2xx, unreadable body, a challenge or rate-limit page where a result list
 * should be) and `[]` only when it answered with no hits, so the caller's
 * failover chain (WebSearch.backendChain in web-search.ts) moves on either way
 * but can tell "nothing found" from "nothing reachable".
 */

import type { SearchRecency, SearchResult } from "./web-search-types.js";
import { failOpenBounds, withLearnedRequest } from "../../utils/deadline.js";
import { opClass } from "../../utils/learned-deadline.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { toolCallTimeoutSignal } from "../../utils/tool-call-context.js";
import { detectTextLanguage } from "../../utils/chat-language-quality.js";
import { trimTrailing } from "../../utils/char-trim.js";

const SEARCH_PRIOR_MS = 15_000; // @provenance prior

/**
 * Fetch and read one search response under the backend's learned deadline
 * (`web-search:<backend>`, never the query). The prior is the former constant
 * and the deadline only grows from it (`failOpenBounds`), so a backend that is
 * slow on this machine is no longer cut early. `undefined` for a non-2xx.
 */
export async function fetchSearchBody<T>(
  backend: string,
  url: string,
  init: RequestInit,
  read: (response: Response) => Promise<T>,
  priorMs = SEARCH_PRIOR_MS
): Promise<T | undefined> {
  return await withLearnedRequest(
    opClass("web-search", backend),
    failOpenBounds(priorMs),
    async (deadlineMs) => {
      const response = await fetch(url, { ...init, signal: toolCallTimeoutSignal(deadlineMs) });
      return response.ok ? await read(response) : undefined;
    }
  );
}

/**
 * Accept-Language for a query: the language it is written in, else no
 * preference. A fixed en-US steered every French or Japanese search toward
 * English pages.
 */
export function acceptLanguageForQuery(query: string): string {
  const language = detectTextLanguage(query);
  return language ? `${language},*;q=0.5` : "*";
}

/**
 * DuckDuckGo wraps result links in a redirect ("//duckduckgo.com/l/?uddg=<url>").
 * Decode to the destination URL so domain filtering, prefetch, and the model
 * all see the real source instead of the redirector.
 */
export function decodeDuckDuckGoUrl(raw: string): string {
  let url = raw;
  const wrapped = url.match(/[?&]uddg=([^&]+)/);
  if (wrapped?.[1]) {
    try {
      url = decodeURIComponent(wrapped[1]);
    } catch (error) {
      // keep raw
      noteSuppressedError("web-search-backends.decodeDuckDuckGoUrl", error, "probe");
    }
  }
  url = url.replace(/&amp;/g, "&");
  if (url.startsWith("//")) url = `https:${url}`;
  return url;
}

export async function searchDuckDuckGo(
  query: string,
  maxResults: number,
  recency?: SearchRecency,
  page = 1
): Promise<SearchResult[] | null> {
  try {
    const df = recency ? { day: "d", week: "w", month: "m", year: "y" }[recency] : undefined;
    const offset = page > 1 ? (page - 1) * maxResults : 0;
    const url =
      `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}` +
      (df ? `&df=${df}` : "") +
      (offset > 0 ? `&s=${offset}` : "");

    const html = await fetchSearchBody(
      "duckduckgo",
      url,
      {
        headers: {
          "User-Agent": "Mokun/1.0 (Agent Web Search)",
          "Accept-Language": acceptLanguageForQuery(query)
        }
      },
      // 202 is DuckDuckGo's anomaly challenge: a page with no result list that
      // still reads as success to `response.ok`.
      async (response) => (response.status === 200 ? await response.text() : undefined)
    );
    if (html === undefined) return null;

    // Parse results from HTML. URL and title come from the SAME result__a
    // anchor — pairing separate matchAll lists by index misaligns every
    // following result as soon as one block lacks a field (or a title
    // contains markup). The snippet is searched only within the current
    // result's HTML segment for the same reason.
    const results: SearchResult[] = [];
    const anchors = [...html.matchAll(/<a([^>]*class="result__a"[^>]*)>([\s\S]*?)<\/a>/g)];
    for (let i = 0; i < anchors.length && results.length < maxResults; i++) {
      const match = anchors[i]!;
      const href = match[1]?.match(/href="([^"]+)"/)?.[1];
      if (!href) continue;
      const url = decodeDuckDuckGoUrl(href);
      if (!url.startsWith("http")) continue;
      const title = (match[2] ?? "")
        .replace(/<[^>]+>/g, "")
        .replace(/&amp;/g, "&")
        .trim();
      const segmentEnd = i + 1 < anchors.length ? anchors[i + 1]!.index : html.length;
      const segment = html.slice(match.index ?? 0, segmentEnd);
      const snippet =
        segment
          .match(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/)?.[1]
          ?.replace(/<[^>]+>/g, "")
          .trim() ?? "";
      results.push({ title: title || "(no title)", url, snippet, source: "web" });
    }

    // Zero anchors answer "nothing found" only on DuckDuckGo's own empty page;
    // any other page without a result list is a block, consent or error page.
    if (results.length === 0 && !html.includes('class="no-results"')) return null;
    return results;
  } catch (error) {
    noteSuppressedError("web-search-backends.searchDuckDuckGo", error, "probe");
    return null;
  }
}

export async function searchBrave(
  query: string,
  maxResults: number,
  apiKey: string,
  recency?: SearchRecency,
  page = 1
): Promise<SearchResult[] | null> {
  try {
    const freshness = recency
      ? { day: "pd", week: "pw", month: "pm", year: "py" }[recency]
      : undefined;
    const offset = page > 1 ? (page - 1) * maxResults : 0;
    const url =
      `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${maxResults}` +
      (offset > 0 ? `&offset=${offset}` : "") +
      (freshness ? `&freshness=${freshness}` : "");

    const data = await fetchSearchBody(
      "brave",
      url,
      {
        headers: {
          Accept: "application/json",
          "Accept-Encoding": "json",
          "X-Subscription-Token": apiKey
        }
      },
      async (response) => (await response.json()) as Record<string, unknown>
    );
    if (!data) return null;
    const webObj = data.web as Record<string, unknown> | undefined;
    const webResults = webObj?.results as Array<Record<string, string>> | undefined;
    if (!webResults) return null;

    return webResults
      .slice(0, maxResults)
      .map((r): SearchResult => {
        const publishedAt = r.page_age || r.age || "";
        return {
          title: r.title || r.meta_title || "(no title)",
          url: r.url || "",
          snippet: r.description || r.meta_description || "",
          source: "web",
          ...(publishedAt ? { publishedAt } : {})
        };
      })
      .filter((r) => r.url.length > 0);
  } catch (error) {
    noteSuppressedError("web-search-backends.searchBrave", error, "probe");
    return null;
  }
}

/** SearXNG `language` from the query's language; absent = the instance default. */
function queryLanguageParam(query: string): string {
  const language = detectTextLanguage(query);
  return language ? `&language=${language}` : "";
}

export async function searchSearXNG(
  query: string,
  maxResults: number,
  baseUrl: string,
  recency?: SearchRecency,
  page = 1
): Promise<SearchResult[] | null> {
  try {
    const cleanUrl = trimTrailing(baseUrl, "/");
    // SearXNG accepts day/month/year — week widens to month rather than dropping the filter.
    const timeRange = recency
      ? { day: "day", week: "month", month: "month", year: "year" }[recency]
      : undefined;
    const url =
      `${cleanUrl}/search?q=${encodeURIComponent(query)}&format=json` +
      (page > 1 ? `&pageno=${page}` : "") +
      (timeRange ? `&time_range=${timeRange}` : "") +
      queryLanguageParam(query);

    const data = await fetchSearchBody(
      "searxng",
      url,
      {},
      async (response) => (await response.json()) as Record<string, unknown>
    );
    if (!data) return null;
    const results = data.results as Array<Record<string, string>> | undefined;
    if (!results) return null;

    return results
      .slice(0, maxResults)
      .map((r): SearchResult => ({
        title: r.title || "(no title)",
        url: r.url || "",
        snippet: r.content || "",
        source: "web",
        ...(r.publishedDate ? { publishedAt: r.publishedDate } : {})
      }))
      .filter((r) => r.url.length > 0);
  } catch (error) {
    noteSuppressedError("web-search-backends.searchSearXNG", error, "probe");
    return null;
  }
}
