/**
 * Same-host crawl graph for web_fetch. Follows markdown links up to a depth
 * cap; every hop still goes through the existing fetch + SSRF path.
 */

import { currentHopAdmission } from "../../utils/tool-call-context.js";
import { validateFetchUrl } from "./web-search-ssrf.js";
import type { WebFetchPageResult } from "./web-fetch-result.js";
import { progressHostLabel, reportToolProgress } from "../tool-progress.js";
import { phrase } from "../../agent/presentation/display-catalog/render-phrase.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";

const LINK_RE = /\[[^\]]*]\((https?:\/\/[^)\s]+)\)/gi;

export function extractMarkdownHttpLinks(markdown: string, baseUrl: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  for (const match of markdown.matchAll(LINK_RE)) {
    const href = match[1];
    if (!href || seen.has(href)) continue;
    seen.add(href);
    found.push(href);
  }
  try {
    const origin = new URL(baseUrl).origin;
    for (const match of markdown.matchAll(/\[[^\]]*]\((\/[^)\s]+)\)/gi)) {
      const abs = `${origin}${match[1]}`;
      if (seen.has(abs)) continue;
      seen.add(abs);
      found.push(abs);
    }
  } catch (error) {
    noteSuppressedError("web-fetch-crawl.extractMarkdownHttpLinks", error, "probe");
  }
  return found;
}

function sameHost(a: string, b: string): boolean {
  try {
    return new URL(a).hostname === new URL(b).hostname;
  } catch (error) {
    noteSuppressedError("web-fetch-crawl.sameHost", error, "probe");
    return false;
  }
}

export interface CrawledPage {
  url: string;
  depth: number;
  content: string;
  failure?: string;
}

/** A page of the graph that could not be read: its failure is the producer's, as on a fetched page. */
function failedCrawlPage(url: string, depth: number, failure: string): CrawledPage {
  return { url, depth, content: `Error: ${failure}`, failure };
}

export async function crawlFetchGraph(input: {
  startUrls: string[];
  fetchUrl: (url: string) => Promise<WebFetchPageResult>;
  maxDepth: number;
  maxPages: number;
  sameHost: boolean;
}): Promise<CrawledPage[]> {
  const maxDepth = Math.max(0, Math.min(3, Math.floor(input.maxDepth)));
  const maxPages = Math.max(1, Math.min(12, Math.floor(input.maxPages)));
  const queue: Array<{ url: string; depth: number }> = input.startUrls.map((url) => ({
    url,
    depth: 0
  }));
  const admitHop = currentHopAdmission();
  const seen = new Set<string>();
  const pages: CrawledPage[] = [];

  while (queue.length > 0 && pages.length < maxPages) {
    const next = queue.shift();
    if (!next || seen.has(next.url)) continue;
    const allowed = validateFetchUrl(next.url);
    if (!allowed.ok) {
      // A URL the model named is answered; a link a page offered is just not followed.
      if (next.depth === 0) pages.push(failedCrawlPage(next.url, 0, allowed.reason));
      continue;
    }
    // Start URLs were judged by the call's permission; a followed link is a new page a page chose.
    if (next.depth > 0 && admitHop(next.url) !== undefined) continue;
    if (input.sameHost && !input.startUrls.some((start) => sameHost(start, next.url))) continue;
    seen.add(next.url);
    reportToolProgress({
      activity: phrase("progress.crawling_page", {
        index: pages.length + 1,
        max: maxPages,
        depth: next.depth,
        host: progressHostLabel(next.url)
      })
    });
    let fetched: WebFetchPageResult;
    try {
      fetched = await input.fetchUrl(next.url);
    } catch (error) {
      pages.push(failedCrawlPage(next.url, next.depth, unknownErrorMessage(error, "fetch failed")));
      continue;
    }
    pages.push({
      url: fetched.finalUrl || next.url,
      depth: next.depth,
      content: fetched.content,
      ...(fetched.failure !== undefined ? { failure: fetched.failure } : {})
    });
    if (next.depth >= maxDepth || fetched.failure !== undefined || !fetched.content) continue;
    for (const href of extractMarkdownHttpLinks(fetched.content, fetched.finalUrl || next.url)) {
      if (seen.has(href) || pages.length + queue.length >= maxPages) continue;
      if (input.sameHost && !sameHost(next.url, href)) continue;
      queue.push({ url: href, depth: next.depth + 1 });
    }
  }
  return pages;
}
