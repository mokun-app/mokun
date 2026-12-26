/**
 * Firefox cookie stores (`cookies.sqlite`, values in plaintext). Only cookies
 * the user can use as first party: the default container's, and of Total
 * Cookie Protection partitions only a site's own. `schemeMap` has no
 * Playwright counterpart and is not read.
 */

import { noteSuppressedError } from "../../../utils/unknown-error.js";
import {
  integer,
  isUsableCookie,
  liveExpiry,
  ownPartitionKey,
  sameSiteOf,
  text,
  withCopiedDatabase
} from "./browser-cookie-store-file.js";
import type { BrowserCookieRead, BrowserCookieSource, PaneCookie } from "./browser-cookie-types.js";

/** Newer Firefox stores `expiry` in milliseconds; seconds stay below this. */
const SECONDS_CEILING = 100_000_000_000; // @provenance design

/** None / Lax / Strict are 0 / 1 / 2; any other value is "not declared", which browsers treat as Lax. */
function sameSiteKind(value: number): "strict" | "lax" | "none" {
  if (value === 2) return "strict";
  if (value === 0) return "none";
  return "lax";
}

/**
 * `originAttributes` of a row: `^userContextId=2&partitionKey=%28https%2Cexample.com%29`.
 * `usable` is false for a container, first-party-isolated or private cookie;
 * `topLevelSite` is the partition's site (`https://example.com`) when partitioned.
 */
export function parseFirefoxOriginAttributes(raw: string): {
  usable: boolean;
  topLevelSite: string | null;
} {
  if (!raw) return { usable: true, topLevelSite: null };
  const attributes = new Map<string, string>();
  for (const pair of raw.replace(/^\^/, "").split("&")) {
    const eq = pair.indexOf("=");
    if (eq <= 0) continue;
    try {
      attributes.set(pair.slice(0, eq), decodeURIComponent(pair.slice(eq + 1)));
    } catch (error) {
      noteSuppressedError("firefox-cookie-reader.origin-attributes", error, "probe");
      return { usable: false, topLevelSite: null };
    }
  }
  const isolated = ["userContextId", "firstPartyDomain", "privateBrowsingId"].some((key) => {
    const value = attributes.get(key);
    return value !== undefined && value !== "" && value !== "0";
  });
  if (isolated) return { usable: false, topLevelSite: null };
  const partition = attributes.get("partitionKey");
  if (partition === undefined || partition === "") return { usable: true, topLevelSite: null };
  // "(https,example.com)", optionally followed by ",<port>" or ",f".
  const match = /^\((https?),([^,)]+)(?:,[^)]*)?\)$/.exec(partition);
  return match
    ? { usable: true, topLevelSite: `${match[1]}://${match[2]}` }
    : { usable: false, topLevelSite: null };
}

export function readFirefoxCookieStore(
  source: BrowserCookieSource,
  nowMs: number = Date.now()
): BrowserCookieRead {
  return withCopiedDatabase(source.cookiesPath, source.browserName, (db) => {
    const statement = db.prepare("SELECT * FROM moz_cookies");
    statement.setReadBigInts(true);
    const cookies: PaneCookie[] = [];
    for (const row of statement.all() as Array<Record<string, unknown>>) {
      const origin = parseFirefoxOriginAttributes(text(row.originAttributes));
      if (!origin.usable) continue;
      const domain = text(row.host);
      let partitionKey: string | undefined;
      if (origin.topLevelSite) {
        const own = ownPartitionKey(domain, origin.topLevelSite);
        if (!own) continue;
        partitionKey = own;
      }
      const rawExpiry = integer(row.expiry);
      const expires = liveExpiry(rawExpiry > SECONDS_CEILING ? rawExpiry / 1000 : rawExpiry, nowMs);
      if (expires === null) continue;
      const secure = integer(row.isSecure) !== 0;
      // What the site declared; `sameSite` may already carry a browser default.
      const declared = row.rawSameSite === undefined ? row.sameSite : row.rawSameSite;
      const cookie: PaneCookie = {
        name: text(row.name),
        value: text(row.value),
        // A leading dot marks a domain cookie; Firefox stores a host-only one without it.
        domain,
        path: text(row.path) || "/",
        expires,
        httpOnly: integer(row.isHttpOnly) !== 0,
        secure,
        sameSite: sameSiteOf(sameSiteKind(integer(declared)), secure),
        ...(partitionKey ? { partitionKey } : {})
      };
      if (isUsableCookie(cookie)) cookies.push(cookie);
    }
    return { cookies, unreadable: 0 };
  });
}
