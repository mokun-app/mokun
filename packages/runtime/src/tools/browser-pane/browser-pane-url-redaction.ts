/**
 * How a URL of the browser pane is shown and stored: the values of
 * token-bearing query parameters and fragment tokens never leave with it.
 */

import { truncate } from "../../utils/text-utils.js";

/**
 * Per-URL cap: ordinary request URLs are far shorter, so only pathological ones
 * (`data:` payloads, inlined query blobs) are cut, past the route and params.
 * @provenance cap
 */
export const BROWSER_PANE_URL_MAX = 500;
/**
 * Query parameters whose value never reaches the agent or the pane: the pane's
 * pages are sign-in flows and APIs, where these routinely carry live tokens.
 */
const SENSITIVE_QUERY_PARAM_RE =
  /^(?:access_?token|refresh_?token|id_?token|token|api_?key|apikey|key|secret|password|passwd|pwd|sig|signature|auth|authorization|session|session_?id|sid|jwt|bearer|code)$/i;

const REDACTED = "redacted";

/** Strip the values of token-bearing query parameters and fragment tokens. */
export function redactBrowserPaneUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return raw;
  }
  let changed = false;
  for (const name of [...url.searchParams.keys()]) {
    if (SENSITIVE_QUERY_PARAM_RE.test(name) && url.searchParams.get(name) !== REDACTED) {
      url.searchParams.set(name, REDACTED);
      changed = true;
    }
  }
  if (url.hash && /(?:access_token|id_token|token|code)=/i.test(url.hash)) {
    url.hash = `#${REDACTED}`;
    changed = true;
  }
  return changed ? url.toString() : raw;
}

/** A URL as stored: token values redacted, kept whole up to the cap, then cut with the shared truncation marker. */
export function capBrowserPaneUrl(url: string): string {
  return truncate(redactBrowserPaneUrl(url), BROWSER_PANE_URL_MAX);
}
