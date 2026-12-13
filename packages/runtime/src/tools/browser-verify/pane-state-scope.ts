import { isLoopbackHostname, isLoopbackHttpUrl } from "../../utils/loopback-host.js";
import { isRecord } from "../../utils/unknown-record.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/** Which of the pane's cookies and storage origins a verify run may inherit. */
export interface PaneStateScope {
  cookie: (cookie: { domain: string }) => boolean;
  origin: (origin: string) => boolean;
}

function cookieDomainCovers(cookieDomain: string, host: string): boolean {
  const domain = cookieDomain.trim().toLowerCase().replace(/^\./, "");
  return host === domain || host.endsWith(`.${domain}`);
}

/**
 * Verify is classed read-only and may open any public URL, so by default only
 * state served from this machine rides along. `approvedUrl` is a non-local page
 * the user approved signed-in state for: that one site (cookies that apply to
 * its host, its origin) joins the scope, nothing else.
 */
export function paneStateScope(approvedUrl?: string): PaneStateScope {
  let approved: URL | undefined;
  try {
    approved = approvedUrl ? new URL(approvedUrl) : undefined;
  } catch {
    approved = undefined;
  }
  const host = approved?.hostname.toLowerCase();
  return {
    cookie: (cookie) =>
      isLoopbackHostname(cookie.domain) ||
      (host !== undefined && cookieDomainCovers(cookie.domain, host)),
    origin: (origin) =>
      isLoopbackHttpUrl(origin) || (approved !== undefined && origin === approved.origin)
  };
}

/**
 * Narrow a Playwright storageState to the scope. Unparseable input, or nothing
 * left in scope, yields nothing.
 */
export function scopeStorageState(
  storageStateJson: string,
  scope: PaneStateScope
): string | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(storageStateJson);
  } catch (error) {
    noteSuppressedError("pane-state-scope.scopeStorageState", error, "probe");
    return undefined;
  }
  if (!isRecord(parsed)) return undefined;
  const cookies = Array.isArray(parsed.cookies)
    ? parsed.cookies.filter(
        (cookie) =>
          isRecord(cookie) &&
          typeof cookie.domain === "string" &&
          scope.cookie({ domain: cookie.domain })
      )
    : [];
  const origins = Array.isArray(parsed.origins)
    ? parsed.origins.filter(
        (origin) =>
          isRecord(origin) && typeof origin.origin === "string" && scope.origin(origin.origin)
      )
    : [];
  if (cookies.length === 0 && origins.length === 0) return undefined;
  return JSON.stringify({ cookies, origins });
}
