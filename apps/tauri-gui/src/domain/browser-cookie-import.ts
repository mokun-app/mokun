/**
 * Decoded answers of the runtime's `browserPaneCookies` (sign-ins from the
 * user's own browsers for the browser pane): browser profiles, the per-site
 * counts of a scan and the import result. Cookie values never reach a client.
 * Mirrors Swift `BrowserCookieAnswer`.
 */

import { isRecord } from "./is-record.js";
import { uiText } from "../i18n/ui-text.js";

export interface BrowserCookieSourceView {
  id: string;
  browser: string;
  browserName: string;
  /** The profile's own name; empty when the browser has none. */
  profileName: string;
}

export interface BrowserCookieSiteView {
  site: string;
  cookies: number;
}

export interface BrowserCookieStatusView {
  persist: boolean;
  persistAvailable: boolean;
  cookies: number;
  sites: number;
}

export interface BrowserCookieAnswer {
  ok: boolean;
  reason: string | null;
  code: string | null;
  sources: BrowserCookieSourceView[];
  status: BrowserCookieStatusView | null;
  token: string | null;
  sites: BrowserCookieSiteView[];
  unreadable: number;
  imported: { cookies: number; sites: number } | null;
}

export type BrowserCookieParams =
  | { action: "sources" | "dismiss" | "clear" }
  | { action: "scan"; sourceId: string }
  | { action: "import"; token: string; sites: string[]; persist: boolean };

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function readSource(value: unknown): BrowserCookieSourceView[] {
  if (!isRecord(value) || !text(value.id)) return [];
  return [
    {
      id: text(value.id),
      browser: text(value.browser),
      browserName: text(value.browserName) || text(value.browser),
      profileName: text(value.profileName)
    }
  ];
}

function readSite(value: unknown): BrowserCookieSiteView[] {
  if (!isRecord(value) || !text(value.site)) return [];
  return [{ site: text(value.site), cookies: count(value.cookies) }];
}

export function browserCookieFailure(reason: string): BrowserCookieAnswer {
  return {
    ok: false,
    reason,
    code: null,
    sources: [],
    status: null,
    token: null,
    sites: [],
    unreadable: 0,
    imported: null
  };
}

export function readBrowserCookieAnswer(raw: unknown): BrowserCookieAnswer {
  if (!isRecord(raw)) return browserCookieFailure(uiText("app.domain.cookies.noResult"));
  const status = isRecord(raw.status)
    ? {
        persist: raw.status.persist === true,
        persistAvailable: raw.status.persistAvailable === true,
        cookies: count(raw.status.cookies),
        sites: count(raw.status.sites)
      }
    : null;
  const imported = isRecord(raw.imported)
    ? { cookies: count(raw.imported.cookies), sites: count(raw.imported.sites) }
    : null;
  const ok = raw.success === true;
  return {
    ok,
    reason: ok
      ? null
      : text(raw.error) || text(raw.reason) || uiText("app.domain.cookies.unavailable"),
    code: text(raw.code) || null,
    sources: Array.isArray(raw.sources) ? raw.sources.flatMap(readSource) : [],
    status,
    token: text(raw.token) || null,
    sites: Array.isArray(raw.sites) ? raw.sites.flatMap(readSite) : [],
    unreadable: count(raw.unreadable),
    imported
  };
}

/** "Google Chrome — Mein Chrome", or the browser alone. */
export function cookieSourceTitle(source: BrowserCookieSourceView): string {
  return source.profileName ? `${source.browserName} — ${source.profileName}` : source.browserName;
}

/** Sites whose name contains the query (case-insensitive); all for an empty query. */
export function filterCookieSites(
  sites: readonly BrowserCookieSiteView[],
  query: string
): BrowserCookieSiteView[] {
  const needle = query.trim().toLocaleLowerCase();
  return needle
    ? sites.filter((site) => site.site.toLocaleLowerCase().includes(needle))
    : [...sites];
}
