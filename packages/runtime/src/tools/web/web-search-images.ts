/**
 * Image search backends — return DIRECT image URLs for inline chat galleries
 * (create_inline_widget image-gallery), unlike the text backends which
 * return page URLs.
 */

import type { SearchResult } from "./web-search-types.js";
import { fetchSearchBody } from "./web-search-backends.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/**
 * DuckDuckGo image search (unofficial JSON endpoint). Requires a per-query
 * "vqd" token scraped from the regular search page first; the i.js endpoint
 * then returns structured results with direct image + thumbnail URLs.
 */
export async function searchDuckDuckGoImages(
  query: string,
  maxResults: number
): Promise<SearchResult[]> {
  try {
    const tokenPage = await fetchSearchBody(
      "duckduckgo-images",
      `https://duckduckgo.com/?q=${encodeURIComponent(query)}&iax=images&ia=images`,
      { headers: { "User-Agent": "Mokun/1.0 (Agent Web Search)" } },
      (response) => response.text()
    );
    const vqd = tokenPage?.match(/vqd=["']?([\d-]+)["']?/)?.[1];
    if (!vqd) return [];

    const data = await fetchSearchBody(
      "duckduckgo-images",
      `https://duckduckgo.com/i.js?l=wt-wt&o=json&q=${encodeURIComponent(query)}&vqd=${vqd}&p=1`,
      {
        headers: {
          "User-Agent": "Mokun/1.0 (Agent Web Search)",
          Referer: "https://duckduckgo.com/"
        }
      },
      async (response) =>
        (await response.json()) as {
          results?: Array<Record<string, unknown>>;
        }
    );
    if (!data || !Array.isArray(data.results)) return [];

    const results: SearchResult[] = [];
    for (const r of data.results) {
      const imageUrl = typeof r.image === "string" ? r.image : "";
      if (!imageUrl.startsWith("https://")) continue;
      results.push({
        title: typeof r.title === "string" && r.title ? r.title : imageUrl,
        url: typeof r.url === "string" && r.url.startsWith("http") ? r.url : imageUrl,
        snippet:
          typeof r.width === "number" && typeof r.height === "number"
            ? `${r.width}×${r.height}`
            : "",
        source: "web",
        imageUrl,
        ...(typeof r.thumbnail === "string" && r.thumbnail.startsWith("https://")
          ? { thumbnailUrl: r.thumbnail }
          : {})
      });
      if (results.length >= maxResults) break;
    }
    return results;
  } catch (error) {
    noteSuppressedError("web-search-images.searchDuckDuckGoImages", error, "probe");
    return [];
  }
}

/** Brave image search API — used when a Brave key is configured (better quality/stability). */
export async function searchBraveImages(
  query: string,
  maxResults: number,
  apiKey: string
): Promise<SearchResult[]> {
  try {
    const data = await fetchSearchBody(
      "brave-images",
      `https://api.search.brave.com/res/v1/images/search?q=${encodeURIComponent(query)}&count=${maxResults}`,
      { headers: { Accept: "application/json", "X-Subscription-Token": apiKey } },
      async (response) => (await response.json()) as { results?: Array<Record<string, unknown>> }
    );
    if (!data || !Array.isArray(data.results)) return [];

    const results: SearchResult[] = [];
    for (const r of data.results) {
      const properties = r.properties as Record<string, unknown> | undefined;
      const thumbnail = r.thumbnail as Record<string, unknown> | undefined;
      const imageUrl = typeof properties?.url === "string" ? properties.url : "";
      if (!imageUrl.startsWith("https://")) continue;
      results.push({
        title: typeof r.title === "string" && r.title ? r.title : imageUrl,
        url: typeof r.url === "string" && r.url.startsWith("http") ? r.url : imageUrl,
        snippet: "",
        source: "web",
        imageUrl,
        ...(typeof thumbnail?.src === "string" && thumbnail.src.startsWith("https://")
          ? { thumbnailUrl: thumbnail.src }
          : {})
      });
      if (results.length >= maxResults) break;
    }
    return results;
  } catch (error) {
    noteSuppressedError("web-search-images.searchBraveImages", error, "probe");
    return [];
  }
}
