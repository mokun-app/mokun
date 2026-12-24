/**
 * Post-processing filters shared by every web search backend: domain
 * allow/block lists, recency windowing, and the result-count clamp.
 */

import type {
  SearchCallOptions,
  SearchRecency,
  SearchResult,
  SearchSourceKind
} from "./web-search-types.js";
import { isNewsPublisherHost } from "../news-publishers.js";
import { isUnspacedScriptWord } from "../../utils/text-segmentation.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/** Hosts match a domain if equal to it or a subdomain of it. */
function hostMatchesDomain(url: string, domains: string[]): boolean {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch (error) {
    noteSuppressedError("web-search-filters.hostMatchesDomain", error, "probe");
    return false;
  }
  return domains.some((entry) => {
    const domain = entry.toLowerCase().replace(/^\*?\.?/, "");
    return domain.length > 0 && (host === domain || host.endsWith(`.${domain}`));
  });
}

export function filterByDomains(
  results: SearchResult[],
  options: SearchCallOptions
): SearchResult[] {
  let filtered = results;
  if (options.allowedDomains && options.allowedDomains.length > 0) {
    filtered = filtered.filter((r) => hostMatchesDomain(r.url, options.allowedDomains!));
  }
  if (options.blockedDomains && options.blockedDomains.length > 0) {
    filtered = filtered.filter((r) => !hostMatchesDomain(r.url, options.blockedDomains!));
  }
  return filtered;
}

/**
 * The hard filters of one search, each relaxed when it would leave nothing: a
 * filter orders what to read, it does not decide whether there is anything to
 * read, and an empty list reads as "nothing exists". Each relaxed filter says
 * so in one note, so the model can tell its filter from the web.
 */
export function applySearchFilters(
  results: SearchResult[],
  options: SearchCallOptions
): { results: SearchResult[]; notes: string[] } {
  const notes: string[] = [];
  let current = results;
  const apply = (label: string, narrow: (list: SearchResult[]) => SearchResult[]): void => {
    const kept = narrow(current);
    if (current.length > 0 && kept.length === 0) {
      notes.push(
        `${label} matched none of the ${current.length} results, so they are shown unfiltered`
      );
      return;
    }
    current = kept;
  };
  const { allowedDomains, blockedDomains } = options;
  if (allowedDomains?.length) {
    apply("allowed_domains", (list) => filterByDomains(list, { allowedDomains }));
  }
  if (blockedDomains?.length) {
    apply("blocked_domains", (list) => filterByDomains(list, { blockedDomains }));
  }
  if (options.sourceKind) {
    const kind = options.sourceKind;
    apply(`source_kind "${kind}"`, (list) => filterBySourceKind(list, kind));
  }
  return { results: current, notes };
}

const RECENCY_MS: Record<SearchRecency, number> = {
  day: 24 * 60 * 60 * 1000,
  week: 7 * 24 * 60 * 60 * 1000,
  month: 31 * 24 * 60 * 60 * 1000,
  year: 366 * 24 * 60 * 60 * 1000
};

/** Drop results with a parseable date older than the window; keep undated ones. */
export function filterByRecency(results: SearchResult[], recency: SearchRecency): SearchResult[] {
  const cutoff = Date.now() - RECENCY_MS[recency];
  return results.filter((r) => {
    if (!r.publishedAt) return true;
    const time = Date.parse(r.publishedAt);
    return Number.isNaN(time) || time >= cutoff;
  });
}

export function resolveSearchMaxResults(value: number | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  if (!Number.isFinite(value)) return fallback;
  return Math.max(1, Math.min(20, Math.floor(value)));
}

/** 1-based search page. Backends that cannot paginate return [] so the chain can fail over. */
export function resolveSearchPage(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 1;
  return Math.max(1, Math.min(20, Math.floor(value)));
}

/**
 * Host classes of the web stack — one owner for "what kind of source is this
 * page": the `source_kind` search filter, deep_research's reading order and
 * its confidence all read it. Classes describe a KIND of publisher (official,
 * scholarly, documentation, news, user-generated), never a topic. News is a
 * per-country publisher registry (`news-publishers.ts`); the other classes are
 * named hosts here plus top-level shapes below.
 */
const SOURCE_KIND_HOSTS: Record<Exclude<SearchSourceKind, "news">, string[]> = {
  academic: [
    "arxiv.org",
    "pubmed.ncbi.nlm.nih.gov",
    "ncbi.nlm.nih.gov",
    "scholar.google.com",
    "doi.org",
    "jstor.org",
    "springer.com",
    "nature.com",
    "sciencedirect.com",
    "acm.org",
    "ieee.org",
    "wiley.com",
    "tandfonline.com",
    "sagepub.com",
    "cambridge.org",
    "academic.oup.com",
    "degruyter.com",
    "muse.jhu.edu",
    "ssrn.com",
    "semanticscholar.org",
    "core.ac.uk",
    "hal.science",
    "zenodo.org",
    "philpapers.org",
    "researchgate.net",
    "academia.edu",
    "openalex.org",
    "biorxiv.org",
    "medrxiv.org",
    "plos.org",
    "frontiersin.org",
    "mdpi.com"
  ],
  docs: ["readthedocs.io", "developer.mozilla.org", "docs.python.org", "learn.microsoft.com"],
  official: ["who.int", "un.org", "europa.eu", "bund.de", "gov.uk", "cdc.gov", "nih.gov"]
};

/** Scholarly hosting by shape: university domains, journal and repository hosts. */
const ACADEMIC_HOST_RE =
  /\.edu(?:\.[a-z]{2})?$|\.ac\.[a-z]{2}$|^(?:journals?|digitalcommons|repository|scholar|eprints|opus|ojs)\.|(?:^|\.)(?:uni|univ)-[a-z0-9-]+\.[a-z]{2,}$/;
/** Public bodies by top-level shape. */
const OFFICIAL_HOST_RE =
  /\.(?:gov|mil|int)(?:\.[a-z]{2})?$|\.(?:gv|go|gob|gouv)\.[a-z]{2}$|\.admin\.ch$/;
/** Paths that only scholarly publishers use. */
const ACADEMIC_PATH_RE = /\/doi\/|\/abs\/\d|\/article\/view\/|\/handle\/\d/;

/**
 * User-generated, social and video platforms: often a lead, rarely a citable
 * source. A reading preference, never a filter.
 */
const COMMUNITY_HOSTS = [
  "reddit.com",
  "quora.com",
  "youtube.com",
  "youtu.be",
  "tiktok.com",
  "instagram.com",
  "facebook.com",
  "x.com",
  "twitter.com",
  "pinterest.com",
  "threads.net",
  "tumblr.com"
];

export type SourceClass = SearchSourceKind | "community";

function hostIn(host: string, entries: readonly string[]): boolean {
  return entries.some((entry) => host === entry || host.endsWith(`.${entry}`));
}

/** The publisher class of a page, or undefined for an ordinary site. */
export function classifySourceHost(url: string): SourceClass | undefined {
  let host: string;
  let pathname: string;
  try {
    const parsed = new URL(url);
    host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    pathname = parsed.pathname.toLowerCase();
  } catch (error) {
    noteSuppressedError("web-search-filters.classifySourceHost", error, "probe");
    return undefined;
  }
  // Named hosts first (pubmed sits under nih.gov but is scholarly), then shapes.
  if (hostIn(host, SOURCE_KIND_HOSTS.academic)) return "academic";
  if (hostIn(host, SOURCE_KIND_HOSTS.official)) return "official";
  if (hostIn(host, SOURCE_KIND_HOSTS.docs)) return "docs";
  if (isNewsPublisherHost(host)) return "news";
  if (hostIn(host, COMMUNITY_HOSTS)) return "community";
  if (OFFICIAL_HOST_RE.test(host)) return "official";
  if (ACADEMIC_HOST_RE.test(host) || ACADEMIC_PATH_RE.test(pathname)) return "academic";
  if (/^docs?\./.test(host)) return "docs";
  return undefined;
}

export function parseSearchSourceKind(raw: unknown): SearchSourceKind | undefined {
  if (raw === "academic" || raw === "news" || raw === "docs" || raw === "official") return raw;
  return undefined;
}

export function filterBySourceKind(
  results: SearchResult[],
  kind: SearchSourceKind | undefined
): SearchResult[] {
  if (!kind) return results;
  return results.filter((result) => classifySourceHost(result.url) === kind);
}

/** Host / path tokens in any script: percent-encoded paths are decoded first. */
function similarTokens(value: string): string[] {
  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch (error) {
    noteSuppressedError("web-search-filters.similar-decode", error, "best-effort");
  }
  return decoded
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => [...token].length > (isUnspacedScriptWord(token) ? 1 : 2));
}

/** Rank pages that share host/path tokens with a seed URL (similar-results). */
export function rankSimilarTo(
  results: SearchResult[],
  similarTo: string | undefined
): SearchResult[] {
  if (!similarTo || results.length === 0) return results;
  let seed = similarTo;
  try {
    const parsed = new URL(similarTo);
    seed = `${parsed.hostname} ${parsed.pathname} ${parsed.search}`;
  } catch (error) {
    // keep raw string
    noteSuppressedError("web-search-filters.rankSimilarTo", error, "probe");
  }
  const want = new Set(similarTokens(seed));
  if (want.size === 0) return results;
  return [...results].sort((a, b) => score(b) - score(a));

  function score(result: SearchResult): number {
    const tokens = similarTokens(`${result.title} ${result.url} ${result.snippet}`);
    return tokens.reduce((sum, token) => sum + (want.has(token) ? 1 : 0), 0);
  }
}
