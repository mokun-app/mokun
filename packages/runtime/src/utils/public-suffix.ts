/**
 * Whether a host names one registrant (`news.example.com`) or a suffix many
 * unrelated parties share (`com`, `co.uk`, `github.io`, `s3.amazonaws.com`,
 * `ngrok-free.app`). A permission rule for a shared suffix would let an agent
 * open every site below it. The judgement is the Public Suffix List (ICANN and
 * private sections) as `tldts` ships it.
 *
 * A rule may also never name an address or a name only the local network knows:
 * IP literals, loopback, link-local and private ranges, metadata hosts and
 * names under an unregistered top level (`printer.local`, `intranet`).
 */

import { parse } from "tldts";

import { classifyHostname } from "../mcp/mcp-url-guard.js";

function normalized(rawHost: string): string {
  return rawHost.trim().toLowerCase().replace(/\.$/u, "");
}

/** The host is a public or shared suffix (or a bare label), not a registrant's own domain. */
export function isPublicSuffix(rawHost: string): boolean {
  const host = normalized(rawHost);
  if (host === "" || host.split(".").some((label) => label === "")) return true;
  const parsed = parse(host, { allowPrivateDomains: true });
  return parsed.isIp ? false : parsed.domain === null;
}

/** An IP literal, a loopback / link-local / private / metadata host, or a name under no registered top level. */
export function isLocalNetworkHost(rawHost: string): boolean {
  const host = normalized(rawHost);
  if (classifyHostname(host) !== "public") return true;
  const parsed = parse(host, { allowPrivateDomains: true });
  return parsed.isIp === true || (!parsed.isIcann && !parsed.isPrivate);
}

/** `news.example.com`, `example.co.uk`: a host a rule may name. */
export function isRegistrableHost(host: string): boolean {
  return !isPublicSuffix(host) && !isLocalNetworkHost(host);
}

/** The registrant's domain of a public host (`events.example.org` → `example.org`); undefined for a suffix or a local name. */
export function registrableDomainOf(rawHost: string): string | undefined {
  const host = normalized(rawHost);
  if (!isRegistrableHost(host)) return undefined;
  return parse(host, { allowPrivateDomains: true }).domain ?? undefined;
}
