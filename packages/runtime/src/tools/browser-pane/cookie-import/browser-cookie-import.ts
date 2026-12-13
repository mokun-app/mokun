/**
 * The two steps of a cookie import. `scan` reads one source (the OS may ask
 * the user to unlock it) and answers per-site counts under a short-lived
 * token; `take` hands over the cookies of the sites the user chose. Cookie
 * values never leave the runtime — clients only see sites and counts.
 */

import { randomUUID } from "node:crypto";

import { protectedAccessError } from "./browser-cookie-access.js";
import {
  discoverBrowserCookieSources,
  summarizeBrowserCookieSource
} from "./browser-cookie-sources.js";
import { cookieSiteOf } from "./browser-cookie-store-file.js";
import {
  BrowserCookieImportError,
  type BrowserCookieRead,
  type BrowserCookieSite,
  type BrowserCookieSource,
  type BrowserCookieSourceSummary,
  type PaneCookie
} from "./browser-cookie-types.js";
import { readChromiumCookieStore, resolveChromiumCookieKeys } from "./chromium-cookie-reader.js";
import { readFirefoxCookieStore } from "./firefox-cookie-reader.js";
import { readSafariCookieStore } from "./safari-cookie-reader.js";

export interface BrowserCookieScan {
  token: string;
  source: BrowserCookieSourceSummary;
  /** Most cookies first. */
  sites: BrowserCookieSite[];
  /** Values the OS would not decrypt (e.g. Chromium app-bound encryption). */
  unreadable: number;
}

export interface BrowserCookieImporterOptions {
  discover?: () => BrowserCookieSource[];
  read?: (source: BrowserCookieSource) => Promise<BrowserCookieRead>;
  now?: () => number;
}

/** A scan the user has not answered expires: its cookies are dropped from memory. */
const SCAN_TTL_MS = 10 * 60_000; // @provenance design
const SOURCES_TTL_MS = 30_000;

export function groupCookiesBySite(cookies: readonly PaneCookie[]): BrowserCookieSite[] {
  const counts = new Map<string, number>();
  for (const cookie of cookies) {
    const site = cookieSiteOf(cookie.domain);
    counts.set(site, (counts.get(site) ?? 0) + 1);
  }
  return [...counts]
    .map(([site, count]) => ({ site, cookies: count }))
    .sort((a, b) => b.cookies - a.cookies || a.site.localeCompare(b.site));
}

export async function readBrowserCookies(source: BrowserCookieSource): Promise<BrowserCookieRead> {
  switch (source.engine) {
    case "chromium":
      return readChromiumCookieStore(source, await resolveChromiumCookieKeys(source));
    case "firefox":
      return readFirefoxCookieStore(source);
    case "safari":
      return readSafariCookieStore(source);
  }
}

export class BrowserCookieImporter {
  private readonly discover: () => BrowserCookieSource[];
  private readonly read: (source: BrowserCookieSource) => Promise<BrowserCookieRead>;
  private readonly now: () => number;
  private cachedSources: { at: number; list: BrowserCookieSource[] } | null = null;
  /** One open scan at a time: a new one replaces it. */
  private pending: { token: string; cookies: PaneCookie[]; at: number } | null = null;

  constructor(options: BrowserCookieImporterOptions = {}) {
    this.discover = options.discover ?? (() => discoverBrowserCookieSources());
    this.read = options.read ?? readBrowserCookies;
    this.now = options.now ?? Date.now;
  }

  sources(): BrowserCookieSource[] {
    const now = this.now();
    if (!this.cachedSources || now - this.cachedSources.at > SOURCES_TTL_MS) {
      this.cachedSources = { at: now, list: this.discover() };
    }
    return this.cachedSources.list;
  }

  /**
   * A browser the OS withheld at discovery: look again (the user may have
   * granted access since) and scan its first profile, else say what to grant.
   */
  private resolveProtected(source: BrowserCookieSource): BrowserCookieSource {
    this.cachedSources = null;
    const resolved = this.sources().find(
      (candidate) => candidate.browser === source.browser && !candidate.protected
    );
    if (!resolved) throw protectedAccessError(source.browserName);
    return resolved;
  }

  async scan(sourceId: string): Promise<BrowserCookieScan> {
    this.pending = null;
    let source = this.sources().find((candidate) => candidate.id === sourceId);
    if (!source) {
      throw new BrowserCookieImportError(
        "no_source",
        "That browser profile is not on this computer."
      );
    }
    if (source.protected) source = this.resolveProtected(source);
    const { cookies, unreadable } = await this.read(source);
    const token = randomUUID();
    this.pending = { token, cookies, at: this.now() };
    return {
      token,
      source: summarizeBrowserCookieSource(source),
      sites: groupCookiesBySite(cookies),
      unreadable
    };
  }

  /** The scanned cookies of `sites`; the scan is closed either way. */
  take(token: string, sites: readonly string[]): PaneCookie[] {
    const pending = this.pending;
    this.pending = null;
    if (!pending || pending.token !== token || this.now() - pending.at > SCAN_TTL_MS) {
      throw new BrowserCookieImportError(
        "expired_scan",
        "This scan has expired. Choose the browser again."
      );
    }
    const chosen = new Set(sites);
    return pending.cookies.filter((cookie) => chosen.has(cookieSiteOf(cookie.domain)));
  }

  /** Drop an unanswered scan (the user cancelled the site selection). */
  discard(): void {
    this.pending = null;
  }
}
