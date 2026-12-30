import { noteSuppressedError } from "../../utils/unknown-error.js";
import { trimTrailing } from "../../utils/char-trim.js";

const MAX_URLS_PER_RESULT = 8; // @provenance cap
const MAX_DOMAINS_PER_RESULT = 8; // @provenance cap

const URL_RE = /\bhttps?:\/\/[^\s<>"'`)\]]+/gi;

/** The first web addresses a text spells out, and their hosts. */
export function extractUrlsAndDomains(text: string): { urls: string[]; domains: string[] } {
  const urls: string[] = [];
  const domains: string[] = [];
  const seenUrls = new Set<string>();
  const seenDomains = new Set<string>();

  for (const match of text.matchAll(URL_RE)) {
    const raw = trimTrailing(match[0], ".,;:!?");
    if (!raw || seenUrls.has(raw)) continue;
    seenUrls.add(raw);
    urls.push(raw);
    try {
      const host = new URL(raw).hostname.toLowerCase();
      if (host && !seenDomains.has(host)) {
        seenDomains.add(host);
        domains.push(host);
      }
    } catch (error) {
      // Ignore malformed URL parses; the raw URL still stays in the ledger.
      noteSuppressedError("named-urls.extractUrlsAndDomains", error, "probe");
    }
    if (urls.length >= MAX_URLS_PER_RESULT && domains.length >= MAX_DOMAINS_PER_RESULT) break;
  }

  return {
    urls: urls.slice(0, MAX_URLS_PER_RESULT),
    domains: domains.slice(0, MAX_DOMAINS_PER_RESULT)
  };
}
