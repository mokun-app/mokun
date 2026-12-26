/**
 * Shared types for the web search subsystem (backends, failover, image
 * search, tool definitions, and the WebSearch service class).
 */

/** A single search result. */
export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  source: "web" | "docs" | "cache";
  /** ISO date or human-readable age when the backend provides it. */
  publishedAt?: string;
  /** Direct image URL (image search only) — feeds create_inline_widget image-gallery. */
  imageUrl?: string;
  /** Smaller preview URL when the backend provides one (image search only). */
  thumbnailUrl?: string;
}

/** Result freshness window, mapped to each backend's native parameter. */
export type SearchRecency = "day" | "week" | "month" | "year";

/** Per-call search options threaded down from the web_search tool arguments. */
export interface SearchCallOptions {
  /** Only keep results whose host is one of (or a subdomain of) these domains. */
  allowedDomains?: string[];
  /** Drop results whose host matches one of these domains. */
  blockedDomains?: string[];
  /** Restrict results to a freshness window where the backend supports it. */
  recency?: SearchRecency;
  /** Per-call result cap. Lower values reduce backend latency and model-context payload. */
  maxResults?: number;
  /** "images" returns direct image URLs (imageUrl per result) instead of web pages. */
  kind?: "web" | "images";
  /** 1-based result page. Default 1. Included in the cache key. */
  page?: number;
  /** Keep results whose host matches a source class (academic / news / docs / official). */
  sourceKind?: SearchSourceKind;
  /** Re-rank results toward pages similar to this URL. */
  similarTo?: string;
  /** Receives the one line saying which filter matched nothing and was relaxed; the model reads it. */
  onFilterNote?: (note: string) => void;
  /** An incognito chat: the query and its results live in memory until the process ends and never reach the disk cache. */
  incognito?: boolean;
}

export type SearchSourceKind = "academic" | "news" | "docs" | "official";

/** Result of a web search operation. */
export interface WebSearchResult {
  success: boolean;
  results?: SearchResult[];
  totalResults?: number;
  query?: string;
  error?: string;
  /** Set when a filter matched none of the results and was relaxed. */
  filterNote?: string;
  /** Set on an empty answer: whether the engines found nothing or could not be reached. */
  emptyNote?: string;
}

/** Cached search result entry. */
export interface CacheEntry {
  query: string;
  results: SearchResult[];
  cachedAt: number;
  ttlMs: number;
  filterNote?: string;
}

/** Result of fetching a single page for web_fetch / web_collect. */
export interface WebFetchResult {
  success: boolean;
  content?: string;
  error?: string;
  requestedUrl: string;
  finalUrl: string;
  redirected: boolean;
  /** Icons the HTML page declares (`web-page-favicon.ts`), absolute, best first. */
  icons?: string[];
}

export interface WebSearchOptions {
  workspaceRoot: string;
  maxResults?: number;
  /** Test seam — production uses the default cache lifetime. */
  cacheTtlHours?: number;
  backend?: "duckduckgo" | "brave" | "searxng" | "exa";
  braveApiKey?: string;
  searxngBaseUrl?: string;
  /** Try the bundled donsetch consensus search before the standard keyless chain. */
  donsetchSearch?: boolean;
  /** Enable Exa neural search (mcp.exa.ai). Works without an API key. */
  exaEnabled?: boolean;
  /** Optional Exa API key for higher rate limits. Implies exaEnabled. */
  exaApiKey?: string;
}

/** The LLM-facing schema of one web tool. */
export type WebToolDefinition = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};
