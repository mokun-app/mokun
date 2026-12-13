/**
 * The URLs and hosts tool results showed verbatim (the egress allow set), and
 * the pages calls named while nothing untrusted was in context.
 */

import { extractUrlsFromText } from "./egress-destination-policy.js";
import { appendBounded, parsedUrl } from "./ledger-support.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

/** @provenance cap */
const MAX_CONTEXT_URLS = 2_048;

export class SeenUrls {
  /** Every URL that appeared verbatim in a tool result (trusted or not) — egress allow set. */
  private readonly urlOrder: string[] = [];
  private readonly urlSet = new Set<string>();
  private readonly hostSet = new Set<string>();
  /** Pages (origin + path) calls named while nothing untrusted was in context: chosen on trusted context alone. */
  private readonly pagesBeforeExposureOrder: string[] = [];
  private readonly pagesBeforeExposureSet = new Set<string>();

  /** Record URLs a tool result showed verbatim (search hits, page links, file text). */
  noteContent(content: string): void {
    const urls = extractUrlsFromText(content, 256);
    appendBounded(this.urlOrder, this.urlSet, urls, MAX_CONTEXT_URLS);
    for (const url of urls) {
      try {
        this.hostSet.add(new URL(url).hostname.toLowerCase());
      } catch (error) {
        console.warn(`[provenance] unparsable context URL skipped: ${unknownErrorMessage(error)}`);
      }
    }
  }

  hasUrl(url: string): boolean {
    return this.urlSet.has(url);
  }

  /**
   * `url` is a URL a result showed with query parameters only taken away: same
   * origin and path, every remaining parameter as the shown one had it.
   * Dropping parameters carries nothing the result did not show.
   */
  hasUrlNarrowedTo(url: string): boolean {
    const target = parsedUrl(url);
    if (!target) return false;
    const page = `${target.origin}${target.pathname}`;
    const wanted = [...target.searchParams];
    for (const seenUrl of this.urlSet) {
      if (!seenUrl.startsWith(page)) continue;
      const seen = parsedUrl(seenUrl);
      if (!seen || `${seen.origin}${seen.pathname}` !== page) continue;
      const shown = [...seen.searchParams];
      if (wanted.every(([key, value]) => shown.some(([k, v]) => k === key && v === value))) {
        return true;
      }
    }
    return false;
  }

  hasHost(host: string): boolean {
    return this.hostSet.has(host.toLowerCase());
  }

  notePagesChosen(pages: readonly string[]): void {
    appendBounded(
      this.pagesBeforeExposureOrder,
      this.pagesBeforeExposureSet,
      pages,
      MAX_CONTEXT_URLS
    );
  }

  hasPageChosen(page: string): boolean {
    return this.pagesBeforeExposureSet.has(page);
  }
}
