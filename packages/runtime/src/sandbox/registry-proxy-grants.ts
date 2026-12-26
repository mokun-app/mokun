/**
 * What each chat's token may reach beyond the registries, and which hosts the
 * proxy refused it.
 */

export const PROXY_USER = "mokun";

/**
 * A literal host name: letters, digits, dots and dashes. No wildcard, port,
 * path or userinfo, so a grant names exactly one host.
 */
export function normalizeProxyHost(rawHost: string): string | undefined {
  const host = rawHost.trim().toLowerCase().replace(/\.$/, "");
  return /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(host) ? host : undefined;
}

/**
 * Hosts a chat's user allowed, by the chat's token (the proxy URL's password,
 * carried only in that chat's spawn env). The proxy is process-wide; this map
 * is what keeps one chat's grant from opening another chat's network.
 */
const hostGrants = new Map<string, ReadonlySet<string>>();
const refusedHosts = new Map<string, Array<{ host: string; at: number }>>();

/** @provenance cap — distinct refused hosts remembered per chat until the next denial reads them; the latest win. */
const REFUSED_HOSTS_PER_CHAT = 8;

/** Replace the hosts `token` may reach beyond the registries. */
export function setProxyHostGrant(token: string, hosts: readonly string[]): void {
  const valid = hosts.flatMap((host) => normalizeProxyHost(host) ?? []);
  if (valid.length === 0) hostGrants.delete(token);
  else hostGrants.set(token, new Set(valid));
}

/** The chat ended: its grants and remembered refusals go with it. */
export function releaseProxyIdentity(token: string): void {
  hostGrants.delete(token);
  refusedHosts.delete(token);
}

/** The hosts the proxy refused for `token` since the last read; reading clears them. */
export function takeProxyRefusals(token: string): string[] {
  const taken = refusedHosts.get(token) ?? [];
  refusedHosts.delete(token);
  return taken.map((refusal) => refusal.host);
}

/**
 * Whether the proxy refused a host for `token` at or after `since` (ms since
 * epoch) — a command that ran then and failed was denied the network, even
 * when it printed nothing (`curl -s`). Does not clear what it reads.
 */
export function proxyRefusedSince(token: string, since: number): boolean {
  return (refusedHosts.get(token) ?? []).some((refusal) => refusal.at >= since);
}

/** The token a client presented (`Proxy-Authorization: Basic mokun:<token>`), if any. */
export function proxyTokenOf(header: string | string[] | undefined): string | undefined {
  const value = Array.isArray(header) ? header[0] : header;
  const match = /^basic\s+(\S+)$/i.exec(value ?? "");
  if (!match?.[1]) return undefined;
  const [user, ...rest] = Buffer.from(match[1], "base64").toString("utf8").split(":");
  return user === PROXY_USER && rest.length > 0 ? rest.join(":") : undefined;
}

export function isGrantedHost(rawHost: string, token: string | undefined): boolean {
  const host = normalizeProxyHost(rawHost);
  return host !== undefined && token !== undefined && hostGrants.get(token)?.has(host) === true;
}

export function noteRefusal(token: string | undefined, rawHost: string): void {
  const host = normalizeProxyHost(rawHost);
  if (!token || !host) return;
  const seen = (refusedHosts.get(token) ?? []).filter((refusal) => refusal.host !== host);
  refusedHosts.set(token, [...seen, { host, at: Date.now() }].slice(-REFUSED_HOSTS_PER_CHAT));
}
