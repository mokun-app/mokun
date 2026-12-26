import { isIP } from "node:net";

import { invalidUrlReason } from "../web/web-search-ssrf.js";
import { classifyHostname, type HostClass } from "../../utils/host-address-class.js";
import { classifyResolvedHostname, type ResolveHost } from "../../utils/url-guard.js";
import { blockedIpReason } from "../web/web-search.js";

const DEFAULT_REFUSED_CLASSES: readonly HostClass[] = ["metadata", "link-local"];

/** Names only a local network resolves; a name with no dot is the router's search domain. */
const LAN_NAME_SUFFIXES = [".local", ".lan", ".home.arpa", ".localdomain", ".internal", ".home"];

export function isPrivateIpv4(host: string): boolean {
  const [a, b] = host.split(".").map(Number) as [number, number];
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/**
 * A device on the user's own network: an RFC 1918 address, a unique-local
 * IPv6 address (fc00::/7), or a name only a LAN resolves. Loopback, link-local
 * and cloud metadata are not private network in this sense.
 */
export function isPrivateNetworkHost(hostname: string): boolean {
  const host = hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
  if (!host || classifyHostname(host) === "metadata") return false;
  const family = isIP(host);
  if (family === 4) return isPrivateIpv4(host);
  if (family === 6) return /^f[cd][0-9a-f]{2}:/.test(host);
  if (host === "localhost" || host.endsWith(".localhost")) return false;
  return !host.includes(".") || LAN_NAME_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

export interface BrowserVerifyUrlOptions {
  /**
   * Let RFC 1918 / unique-local addresses through. The browser pane sets it
   * because a private host is the permission plane's decision, not this
   * validator's; metadata, link-local and every other reserved range stay refused.
   */
  allowPrivateNetwork?: boolean;
}

/** Allow loopback for local app testing; apply SSRF rules for everything else. */
export function validateBrowserVerifyUrl(
  rawUrl: string,
  options: BrowserVerifyUrlOptions = {}
): { ok: true; url: string } | { ok: false; reason: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: invalidUrlReason(rawUrl) };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, reason: `Scheme '${parsed.protocol}' is not allowed. Use http or https.` };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname === "127.0.0.1" ||
    hostname === "::1"
  ) {
    return { ok: true, url: parsed.toString() };
  }

  if (options.allowPrivateNetwork && isIP(hostname) !== 0 && isPrivateNetworkHost(hostname)) {
    return { ok: true, url: parsed.toString() };
  }

  const ipReason = blockedIpReason(hostname);
  if (ipReason) return { ok: false, reason: ipReason };

  if (hostname === "metadata.google.internal") {
    return { ok: false, reason: "Requests to cloud metadata endpoints are not allowed." };
  }

  return { ok: true, url: parsed.toString() };
}

/**
 * {@link validateBrowserVerifyUrl}, and a name is judged by what it resolves
 * to too: one that resolves to cloud metadata or a link-local address is
 * refused whatever the name says, the way the same address as a literal is;
 * the class it resolved to rides in the answer.
 * A caller that must also keep out LAN names passes `refuse` with `"private"`.
 */
export async function validateBrowserVerifyUrlResolved(
  rawUrl: string,
  options: BrowserVerifyUrlOptions & {
    refuse?: readonly HostClass[];
    resolveHost?: ResolveHost;
  } = {}
): Promise<{ ok: true; url: string; hostClass: HostClass } | { ok: false; reason: string }> {
  const checked = validateBrowserVerifyUrl(rawUrl, options);
  if (!checked.ok) return checked;
  const refuse = options.refuse ?? DEFAULT_REFUSED_CLASSES;
  const hostClass = await classifyResolvedHostname(
    new URL(checked.url).hostname,
    options.resolveHost
  );
  if (refuse.includes(hostClass)) {
    return {
      ok: false,
      reason: refuse.includes("private")
        ? "Requests to hosts that resolve to private-network, link-local or cloud metadata addresses are not allowed unless the user approved opening that host."
        : "Requests to hosts that resolve to cloud metadata or link-local addresses are not allowed."
    };
  }
  return { ...checked, hostClass };
}
