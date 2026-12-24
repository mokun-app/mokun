/**
 * Exa neural search backend — Exa's public MCP endpoint, no API key required
 * (an optional key raises rate limits). Protocol: JSON-RPC 2.0 over HTTP with
 * an SSE response (same as opencode's mcp-exa.ts).
 */

import type { SearchResult } from "./web-search-types.js";
import { fetchSearchBody } from "./web-search-backends.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export async function searchExa(
  query: string,
  maxResults: number,
  apiKey?: string
): Promise<SearchResult[] | null> {
  try {
    const url = apiKey
      ? `https://mcp.exa.ai/mcp?exaApiKey=${encodeURIComponent(apiKey)}`
      : "https://mcp.exa.ai/mcp";

    const text = await fetchSearchBody(
      "exa",
      url,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream"
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: {
            name: "web_search_exa",
            arguments: {
              query,
              type: "auto",
              numResults: maxResults,
              livecrawl: "fallback",
              objective: query
            }
          }
        })
      },
      (response) => response.text(),
      25_000
    );
    if (text === undefined) return null;

    for (const line of text.split("\n")) {
      if (!line.startsWith("data: ")) continue;
      try {
        const data = JSON.parse(line.substring(6)) as {
          result?: {
            content?: Array<{ type: string; text: string }>;
            isError?: boolean;
            _meta?: Record<string, unknown>;
          };
        };
        // A rate limit or tool error is a text payload that parses to no hits;
        // it is a backend that did not answer, not a search that found nothing.
        if (data?.result?.isError === true || data?.result?._meta?.["ai.exa/rateLimited"]) {
          return null;
        }
        const content = data?.result?.content?.[0]?.text;
        if (content) {
          const parsed = parseExaResults(content, maxResults);
          // Neither JSON nor Title:/URL: blocks: a payload this parser does not
          // know is "did not answer", so the failover chain takes over (a
          // fabricated single-blob result would carry no usable URL).
          return parsed.length === 0 && !/^\s*[[{]/.test(content) ? null : parsed;
        }
      } catch (error) {
        noteSuppressedError("web-search-exa.searchExa", error, "probe");
        continue;
      }
    }

    return [];
  } catch (error) {
    noteSuppressedError("web-search-exa.searchExa-2", error, "probe");
    return null;
  }
}

/**
 * Parse Exa's MCP payload into individual results. Historically the tool
 * returned JSON ({results: [{title, url, publishedDate, text|…}]}); the
 * current endpoint returns plain text blocks ("Title: …\nURL: …\nPublished:
 * …\nHighlights:\n…" separated by "---"). Both shapes are handled so each
 * entry becomes a real SearchResult with a citable URL.
 */
export function parseExaResults(content: string, maxResults: number): SearchResult[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return parseExaTextResults(content, maxResults);
  }

  const candidates = Array.isArray(parsed)
    ? parsed
    : Array.isArray((parsed as { results?: unknown })?.results)
      ? (parsed as { results: unknown[] }).results
      : [];

  const results: SearchResult[] = [];
  for (const entry of candidates) {
    if (entry === null || typeof entry !== "object") continue;
    const r = entry as Record<string, unknown>;
    const url = typeof r.url === "string" ? r.url : "";
    if (!url.startsWith("http")) continue;
    const snippetSource = [r.text, r.snippet, r.summary, r.highlights]
      .map((v) => (Array.isArray(v) ? v.join(" … ") : typeof v === "string" ? v : ""))
      .find((v) => v.length > 0);
    results.push({
      title: typeof r.title === "string" && r.title ? r.title : url,
      url,
      snippet: snippetSource ?? "",
      source: "web",
      ...(typeof r.publishedDate === "string" && r.publishedDate
        ? { publishedAt: r.publishedDate }
        : {})
    });
    if (results.length >= maxResults) break;
  }
  return results;
}

/** Parse Exa's plain-text result format (Title:/URL:/Published: blocks). */
function parseExaTextResults(content: string, maxResults: number): SearchResult[] {
  const results: SearchResult[] = [];
  // Each result starts with a "Title: …" line; blocks are separated by the
  // next Title line (the "---" separator is not reliable inside page text).
  const blocks = content.split(/^Title:\s*/m).slice(1);
  for (const block of blocks) {
    const [titleLine, ...rest] = block.split("\n");
    const body = rest.join("\n");
    const url = body.match(/^URL:\s*(\S+)/m)?.[1] ?? "";
    if (!url.startsWith("http")) continue;
    const publishedAt = body.match(/^Published:\s*(\S+)/m)?.[1] ?? "";
    // Snippet: everything after the metadata lines, compacted.
    const snippet = body
      .replace(/^(?:URL|Published|Author|Score|Highlights):.*$/gm, "")
      .replace(/\s+/g, " ")
      .trim();
    results.push({
      title: (titleLine ?? "").trim() || url,
      url,
      snippet,
      source: "web",
      ...(publishedAt && publishedAt.toLowerCase() !== "n/a" ? { publishedAt } : {})
    });
    if (results.length >= maxResults) break;
  }
  return results;
}
