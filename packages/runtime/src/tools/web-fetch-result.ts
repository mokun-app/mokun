/**
 * Structured web-fetch metadata and formatting — one plane for redirect truth
 * and digest contamination signals on the web_fetch tool path.
 */

import { normalizeUrlForComparison } from "./web-search-url-normalize.js";

export interface WebFetchPageMeta {
  requestedUrl: string;
  finalUrl: string;
  redirected: boolean;
}

export interface WebFetchPageResult {
  /** Page markdown — or, on a failure, the `Error: …` text the model reads. */
  content: string;
  /** Why the fetch produced no page. Set only by the producer; never inferred from `content`. */
  failure?: string;
  requestedUrl: string;
  finalUrl: string;
  redirected: boolean;
  /** Fetch engine that rendered this content when escalation fired ("donsetch" | "crawl4ai"). */
  engine?: string;
  /** Engine escape-trace (tier, quality) for provenance display. */
  engineDetail?: string;
  /** Icons the static HTML declared (`web-page-favicon.ts`); absent for engine renders. */
  icons?: string[];
}

export function webFetchPageMeta(input: {
  requestedUrl: string;
  finalUrl: string;
}): WebFetchPageMeta {
  const requestedUrl = input.requestedUrl.trim();
  const finalUrl = input.finalUrl.trim() || requestedUrl;
  const redirected =
    normalizeUrlForComparison(requestedUrl) !== normalizeUrlForComparison(finalUrl);
  return { requestedUrl, finalUrl, redirected };
}

/** Machine-readable redirect notice the model must not ignore. */
export function formatWebFetchRedirectNotice(meta: WebFetchPageMeta): string | null {
  if (!meta.redirected) return null;
  return `[redirected: ${meta.requestedUrl} → ${meta.finalUrl}]`;
}

/** Machine-readable provenance line when an escalation engine rendered the page. */
export function formatWebFetchEngineNotice(engine?: string, detail?: string): string | null {
  if (!engine) return null;
  return detail ? `[engine: ${engine} ${detail}]` : `[engine: ${engine}]`;
}

/** Reads back `formatWebFetchEngineNotice`; `rendered` when a browser rendered the page. */
export function parseWebFetchEngineNotice(
  content: string
): { engine: string; rendered: boolean } | null {
  const match = /^\[engine: ([^\s\]]+)(?: ([^\]\n]*))?\]/m.exec(content);
  if (!match) return null;
  return { engine: match[1]!, rendered: /\btier=(?:2|ghost)/.test(match[2] ?? "") };
}

export function prependWebFetchRedirectNotice(content: string, meta: WebFetchPageMeta): string {
  const notice = formatWebFetchRedirectNotice(meta);
  if (!notice) return content;
  if (content.startsWith(notice)) return content;
  return `${notice}\n\n${content}`;
}

export function prependWebFetchEngineNotice(
  content: string,
  engine?: string,
  detail?: string
): string {
  const notice = formatWebFetchEngineNotice(engine, detail);
  if (!notice) return content;
  if (content.startsWith(notice)) return content;
  return `${notice}\n\n${content}`;
}

export function webFetchPageFromContent(
  content: string,
  requestedUrl: string,
  finalUrl?: string
): WebFetchPageResult {
  const meta = webFetchPageMeta({ requestedUrl, finalUrl: finalUrl ?? requestedUrl });
  return { content, ...meta };
}

export function webFetchErrorPage(
  requestedUrl: string,
  error: string,
  finalUrl?: string
): WebFetchPageResult {
  return {
    ...webFetchPageFromContent(`Error: ${error}`, requestedUrl, finalUrl),
    failure: error
  };
}

/**
 * What an HTTP failure means for the next step. The status line alone ("HTTP
 * 403: ") leaves the model to guess whether to retry, rephrase or move on.
 */
export function httpFailureAdvice(failure: string): string | undefined {
  const status = Number(/^HTTP (\d{3})\b/.exec(failure)?.[1]);
  if (status === 404 || status === 410) {
    return "the page is gone: do not retry this URL, find the information at another source";
  }
  if (status === 401 || status === 403) {
    return "the site refuses this client: retrying the same URL fails again, so use another source or set `render_javascript`";
  }
  if (status === 429)
    return "the site is rate-limiting: use another source, or retry this URL later";
  if (status >= 500 && status < 600) {
    return "the site failed on its side: one retry may work, otherwise use another source";
  }
  return undefined;
}

/** A failed page's text with what its status means appended. */
export function withFailureAdvice(content: string, failure: string): string {
  const advice = httpFailureAdvice(failure);
  return advice ? `${content.trimEnd()} (${advice})` : content;
}
