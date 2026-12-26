import type { ResolveHost } from "../utils/url-guard.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import {
  createPublicHttpsAdmission,
  fetchCappedGuarded,
  type CappedResponse
} from "../utils/guarded-fetch.js";
import { DesignRefusalError, refuse, type DesignRefusal } from "./design-error.js";

/**
 * Admission and capped download of the web addresses a website design source
 * touches (the page, its redirects, its stylesheets, its logos). One verdict
 * per address: `WebsiteGuard.admit`; the admission rule and the capped,
 * hop-by-hop download are the shared `utils/guarded-fetch.ts`.
 */

export interface WebsiteGuard {
  /** `null` admits the address; a refusal names why not. */
  admit(url: URL): Promise<DesignRefusal | null>;
}

export function createPublicWebsiteGuard(resolveHost?: ResolveHost): WebsiteGuard {
  const admission = createPublicHttpsAdmission(resolveHost);
  return {
    async admit(url) {
      const verdict = await admission(url);
      return verdict && refuse(verdict === "invalid" ? "url_invalid" : "url_refused");
    }
  };
}

export const publicWebsiteGuard: WebsiteGuard = createPublicWebsiteGuard();

/** The URL a user typed as a website, or null when it is not an http(s) address. */
export function parseWebsiteUrl(input: string): URL | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch (error) {
    noteSuppressedError("design-website-fetch.parse-url", error, "probe");
    return null;
  }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || !url.hostname) return null;
  url.hash = "";
  return url;
}

/** The typed address admitted by `guard`, or the refusal. */
export async function admitWebsiteUrl(
  input: string,
  guard: WebsiteGuard
): Promise<{ ok: true; url: URL } | DesignRefusal> {
  const url = parseWebsiteUrl(input);
  if (!url) return refuse("url_invalid");
  return (await guard.admit(url)) ?? { ok: true, url };
}

export type { CappedResponse };

const USER_AGENT = "Mozilla/5.0 (compatible; Mokun design capture)";

/**
 * GET `url` without cookies, every redirect hop passing `guard`. Resolves
 * `null` when the body passes `maxBytes`; throws a `DesignRefusalError` for a
 * refused hop and an `Error` for anything else (HTTP error, timeout, no route).
 */
export function fetchCapped(
  url: URL,
  options: { guard: WebsiteGuard; maxBytes: number; timeoutMs: number; accept?: string }
): Promise<CappedResponse | null> {
  return fetchCappedGuarded(url, {
    ...options,
    refusalError: (refusal) => new DesignRefusalError(refusal),
    userAgent: USER_AGENT
  });
}
