/**
 * Which address the Canvas's "Compare with the running app" may open. The
 * headless browser loads whatever it is given, so the user's own machine is the
 * only place it goes unasked: a loopback host (`localhost`, `127.0.0.1`,
 * `::1`, a name that resolves only there). Any other host — a LAN device, a
 * staging site — loads only after the user confirmed exactly that host in this
 * request (`confirmedHost`); cloud metadata and link-local addresses are
 * refused whatever was confirmed. Every failure closes: no answer means no
 * load.
 */

import type { ResolveHost } from "../../mcp/mcp-url-guard.js";
import { validateBrowserVerifyUrlResolved } from "../../tools/browser-verify/url-validation.js";

export type CompareUrlRefusal =
  | { code: "url_invalid" }
  | { code: "url_refused" }
  | { code: "compare_host_unconfirmed"; host: string };

const bareHost = (host: string): string => host.toLowerCase().replace(/^\[|\]$/g, "");

/** The address to load, or the refusal the user can act on (`compare_host_unconfirmed` names the host to confirm). */
export async function checkCompareUrl(
  raw: string,
  confirmedHost: string | undefined,
  resolveHost?: ResolveHost
): Promise<{ ok: true; url: string } | ({ ok: false } & CompareUrlRefusal)> {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return { ok: false, code: "url_invalid" };
  }
  if (
    !/^https?:$/.test(parsed.protocol) ||
    parsed.username ||
    parsed.password ||
    !parsed.hostname
  ) {
    return { ok: false, code: "url_invalid" };
  }
  const checked = await validateBrowserVerifyUrlResolved(parsed.toString(), {
    allowPrivateNetwork: true,
    ...(resolveHost ? { resolveHost } : {})
  });
  if (!checked.ok) return { ok: false, code: "url_refused" };
  const host = bareHost(parsed.hostname);
  if (checked.hostClass === "loopback" || (confirmedHost && bareHost(confirmedHost) === host)) {
    return { ok: true, url: checked.url };
  }
  return { ok: false, code: "compare_host_unconfirmed", host };
}
