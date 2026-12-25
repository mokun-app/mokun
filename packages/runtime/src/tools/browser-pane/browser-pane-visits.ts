/**
 * The pages this pane visited, for the address bar's suggestions and the
 * launchpad's recent pages. Bounded, and holds addresses already redacted the
 * way the pane state shows them. With a `RecentPagesStore` the visits persist
 * for the project; without one (an incognito chat) nothing is ever written.
 */

import { foldForMatch, segmentWords } from "../../utils/text-segmentation.js";
import { faviconOriginKey } from "./browser-pane-favicon-origin.js";
import {
  RECENT_PAGES_MAX,
  mergeRecentPages,
  type RecentPage,
  type RecentPagesStore
} from "./browser-pane-recent-pages.js";

export interface BrowserPaneSuggestion {
  url: string;
  title: string;
}

/** Addresses that are no destination: blank tabs and Chromium's error document. */
function remembers(url: string): boolean {
  return /^(https?|file):/i.test(url);
}

/** The address without scheme and `www.`, folded: what a typed prefix is compared with. */
function addressKey(url: string): string {
  return foldForMatch(url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").replace(/^www\./i, ""));
}

export class BrowserPaneVisits {
  /** Oldest visit first (Map order); a revisit moves the page to the end. */
  private readonly pages = new Map<string, { title: string; at: number }>();
  /** Icon per origin (`faviconOriginKey`); each page of the origin shows it. */
  private readonly icons = new Map<string, string>();

  constructor(
    private readonly store?: RecentPagesStore,
    private readonly now: () => number = Date.now
  ) {
    this.absorb(store?.load() ?? []);
  }

  /** Whether visits persist beyond this pane. */
  get persists(): boolean {
    return this.store !== undefined;
  }

  /** The page at `url` is open, with its current title. */
  note(url: string, title: string): void {
    if (this.pages.get(url)?.title === title) return;
    this.record(url, title);
  }

  /** An address another list knew (the Canvas compare's): a visit now, keeping a title already known. */
  add(url: string, title: string): void {
    this.record(url, title || this.pages.get(url)?.title || "");
  }

  private record(url: string, title: string): void {
    if (!remembers(url)) return;
    const at = this.now();
    this.pages.delete(url);
    this.pages.set(url, { title, at });
    if (this.pages.size > RECENT_PAGES_MAX)
      this.pages.delete(this.pages.keys().next().value as string);
    this.store?.save([{ url, title, at, ...this.iconFields(url) }]);
  }

  private iconFields(url: string): { favicon?: string } {
    const favicon = this.faviconOf(url);
    return favicon ? { favicon } : {};
  }

  /** The icon known for the origin of `url`. */
  faviconOf(url: string): string | undefined {
    const origin = faviconOriginKey(url);
    return origin === null ? undefined : this.icons.get(origin);
  }

  /**
   * The origin of `url` has `favicon` (already validated). True when that
   * changed what is shown; the newest visited page of the origin carries it
   * into the store.
   */
  setFavicon(url: string, favicon: string): boolean {
    const origin = faviconOriginKey(url);
    if (origin === null || this.icons.get(origin) === favicon) return false;
    this.icons.set(origin, favicon);
    const newest = [...this.pages.entries()]
      .reverse()
      .find(([page]) => faviconOriginKey(page) === origin);
    if (newest) {
      const [page, { title, at }] = newest;
      this.store?.save([{ url: page, title, at, favicon }]);
    }
    return true;
  }

  /** The newest `limit` pages, latest first, including what other panes of the project visited. */
  recent(limit: number): RecentPage[] {
    this.absorb(this.store?.load() ?? []);
    return [...this.pages.entries()]
      .map(([url, page]) => ({ url, ...page, ...this.iconFields(url) }))
      .reverse()
      .slice(0, limit);
  }

  private absorb(stored: readonly RecentPage[]): void {
    if (stored.length === 0) return;
    for (const { url, favicon } of stored) {
      const origin = faviconOriginKey(url);
      if (favicon && origin !== null && !this.icons.has(origin)) this.icons.set(origin, favicon);
    }
    const merged = mergeRecentPages(
      [...this.pages.entries()].map(([url, page]) => ({ url, ...page })),
      stored.filter((page) => remembers(page.url))
    );
    this.pages.clear();
    for (const { url, title, at } of merged) this.pages.set(url, { title, at });
  }

  /**
   * Up to `limit` pages for the typed `query`: an address that starts with it
   * first, then a title or address word that does, then any containing it;
   * the most recent first within each. An empty query lists the latest pages.
   */
  suggest(query: string, limit: number): BrowserPaneSuggestion[] {
    const folded = foldForMatch(query.trim());
    const ranked: Array<{ rank: number; order: number; page: BrowserPaneSuggestion }> = [];
    let order = 0;
    for (const [url, { title }] of this.pages) {
      order += 1;
      const rank = folded ? this.rankOf(folded, url, title) : 1;
      if (rank > 0) ranked.push({ rank, order, page: { url, title } });
    }
    ranked.sort((a, b) => b.rank - a.rank || b.order - a.order);
    return ranked.slice(0, limit).map((entry) => entry.page);
  }

  private rankOf(folded: string, url: string, title: string): number {
    const key = addressKey(url);
    if (key.startsWith(folded)) return 3;
    const foldedTitle = foldForMatch(title);
    const words = [...segmentWords(foldedTitle), ...segmentWords(key)];
    if (words.some((word) => word.startsWith(folded))) return 2;
    return key.includes(folded) || foldedTitle.includes(folded) ? 1 : 0;
  }
}
