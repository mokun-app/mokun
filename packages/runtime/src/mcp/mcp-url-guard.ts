/**
 * Outbound URL guard for remote MCP servers: the MCP requests themselves, OAuth
 * discovery (RFC 9728 / RFC 8414), registration and token endpoints, and every
 * redirect hop between them.
 *
 * The rule (docs/MCP-Integration.md, "Remote servers and OAuth"):
 *  - The server URL the user typed is trusted AS TYPED — loopback, LAN and
 *    plain http included (Mokun is local-first). Same host, any port, inherits
 *    that trust.
 *  - Every other URL — discovered from metadata or reached by a redirect — must
 *    be https unless it is loopback, and must not point into private,
 *    link-local or loopback space when the trusted server is public. Cloud
 *    metadata addresses (169.254.169.254, fd00:ec2::254, 100.100.100.200,
 *    metadata.google.internal) are never reachable through a derived URL.
 *  - Redirects are followed manually and re-validated per hop; https → http
 *    is refused; a cross-origin hop drops credentials and never re-sends a body.
 *  - Headers from the server config (e.g. a static `Authorization`) are only
 *    sent to the trusted origin — never to an authorization server.
 *
 * Name-based checks resolve DNS once per hop, which closes "public name →
 * private address"; the real transport additionally re-checks the address it is
 * about to dial (`createDialGuard`), which closes a rebinding race between the
 * check and the connect.
 */

import { lookup as dnsLookup } from "node:dns";
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { Agent } from "undici";

import { noteSuppressedError } from "../utils/unknown-error.js";

export type FetchLike = (url: string | URL, init?: RequestInit) => Promise<Response>;

export type HostClass = "loopback" | "private" | "link-local" | "metadata" | "public";

export class McpUrlGuardError extends Error {
  constructor(url: string, detail: string) {
    super(`Blocked MCP request to ${url}: ${detail}`);
    this.name = "McpUrlGuardError";
  }
}

const METADATA_HOSTNAMES = new Set(["metadata.google.internal"]);

/** One reserved address block with the class MCP trust decisions use and the reason web fetches show. */
interface AddressRange {
  cls: Exclude<HostClass, "public">;
  reason: string;
  list: BlockList;
}

type Net = readonly [address: string, prefix: number];

const RANGES: AddressRange[] = [];

/**
 * Registers blocks that share one verdict. An IPv4 block also blocks the same
 * block inside the IPv6 families that carry an IPv4 address (6to4 `2002::/16`,
 * NAT64 `64:ff9b::/96`, IPv4-compatible `::/96`); IPv4-mapped IPv6 is folded
 * onto the IPv4 rules by `BlockList` itself.
 */
function addRange(cls: AddressRange["cls"], reason: string, nets: readonly Net[]): void {
  const list = new BlockList();
  for (const [address, prefix] of nets) {
    if (isIP(address) !== 4) {
      list.addSubnet(address, prefix, "ipv6");
      continue;
    }
    list.addSubnet(address, prefix, "ipv4");
    const [a, b, c, d] = address.split(".").map(Number) as [number, number, number, number];
    const groups = `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
    list.addSubnet(`2002:${groups}::`, 16 + prefix, "ipv6");
    list.addSubnet(`64:ff9b::${groups}`, 96 + prefix, "ipv6");
    list.addSubnet(`::${groups}`, 96 + prefix, "ipv6");
  }
  RANGES.push({ cls, reason, list });
}

// First match wins: cloud metadata addresses sit inside link-local, shared and
// unique-local space and keep that block's wording.
const LINK_LOCAL_V4 = "Requests to link-local/metadata addresses are not allowed.";
const SHARED_V4 = "Requests to shared (carrier-grade NAT) addresses are not allowed.";
const PRIVATE_V4 = "Requests to private IP ranges are not allowed.";
const LOOPBACK_REASON = "Requests to loopback addresses are not allowed.";
const UNIQUE_LOCAL = "Requests to unique-local (private) IPv6 addresses are not allowed.";
addRange("metadata", LINK_LOCAL_V4, [["169.254.169.254", 32]]);
addRange("metadata", SHARED_V4, [["100.100.100.200", 32]]);
addRange("metadata", UNIQUE_LOCAL, [["fd00:ec2::254", 128]]);
addRange("loopback", LOOPBACK_REASON, [
  ["127.0.0.0", 8],
  ["::1", 128]
]);
addRange("private", LOOPBACK_REASON, [["::", 128]]);
addRange("link-local", LINK_LOCAL_V4, [["169.254.0.0", 16]]);
addRange("link-local", "Requests to link-local addresses are not allowed.", [["fe80::", 10]]);
addRange("private", "Requests to 0.0.0.0/8 are not allowed.", [["0.0.0.0", 8]]);
addRange("private", PRIVATE_V4, [
  ["10.0.0.0", 8],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16]
]);
addRange("private", SHARED_V4, [["100.64.0.0", 10]]);
addRange("private", "Requests to IETF protocol addresses are not allowed.", [["192.0.0.0", 24]]);
addRange("private", "Requests to benchmarking address ranges are not allowed.", [
  ["198.18.0.0", 15]
]);
addRange("private", "Requests to multicast and reserved addresses are not allowed.", [
  ["224.0.0.0", 3]
]);
addRange("private", UNIQUE_LOCAL, [["fc00::", 7]]);
addRange("private", "Requests to multicast addresses are not allowed.", [["ff00::", 8]]);
addRange("private", "Requests to local-use NAT64 addresses are not allowed.", [
  ["64:ff9b:1::", 48]
]);
addRange("private", "Requests to Teredo tunnel addresses are not allowed.", [["2001::", 32]]);

function bareHost(hostname: string): string {
  return hostname.replace(/^\[|\]$/g, "").toLowerCase();
}

/** The reserved block an IP literal falls in, or undefined for a public (or non-IP) address. */
export function addressRangeOf(address: string): { cls: HostClass; reason: string } | undefined {
  const ip = bareHost(address).split("%")[0] ?? "";
  const family = isIP(ip);
  if (family === 0) return undefined;
  const type = family === 4 ? "ipv4" : "ipv6";
  return RANGES.find((range) => range.list.check(ip, type));
}

/** Address class of an IP literal (IPv4-mapped IPv6 included). */
export function classifyIpAddress(address: string): HostClass {
  return addressRangeOf(address)?.cls ?? "public";
}

/** Class of a URL hostname without DNS: literals, `localhost`, metadata names. */
export function classifyHostname(hostname: string): HostClass {
  const host = bareHost(hostname);
  if (METADATA_HOSTNAMES.has(host)) return "metadata";
  if (host === "localhost" || host.endsWith(".localhost")) return "loopback";
  return classifyIpAddress(host);
}

export type ResolveHost = (hostname: string) => Promise<string[]>;

export const defaultResolveHost: ResolveHost = async (hostname) =>
  (await lookup(hostname, { all: true, verbatim: true })).map((entry) => entry.address);

const CLASS_RANK: readonly HostClass[] = ["metadata", "link-local", "loopback", "private"];

function worstClass(classes: readonly HostClass[]): HostClass {
  return CLASS_RANK.find((cls) => classes.includes(cls)) ?? "public";
}

/** Worst class among a hostname and (for names) its resolved addresses. */
async function resolvedClass(hostname: string, resolveHost: ResolveHost): Promise<HostClass> {
  const literal = classifyHostname(hostname);
  if (literal !== "public" || isIP(bareHost(hostname)) !== 0) return literal;
  return classifyResolvedHostname(hostname, resolveHost);
}

/**
 * Class of a hostname by what it RESOLVES to, for a caller that connects from
 * this process itself (a readiness probe, a verify run). `classifyHostname`
 * trusts the spelling `*.localhost`; here such a name is loopback only when
 * every address it resolves to is, and a name no resolver knows has no address
 * to reach, so it stays loopback. Best effort like the rest of this guard: the
 * connect may resolve again.
 */
export async function classifyResolvedHostname(
  hostname: string,
  resolveHost: ResolveHost = defaultResolveHost
): Promise<HostClass> {
  const host = bareHost(hostname);
  if (host === "localhost" || isIP(host) !== 0 || METADATA_HOSTNAMES.has(host)) {
    return classifyHostname(host);
  }
  const localhostName = host.endsWith(".localhost");
  let addresses: string[];
  try {
    addresses = await resolveHost(host);
  } catch (error) {
    noteSuppressedError("mcp-url-guard.classifyResolvedHostname", error, "probe");
    return localhostName ? "loopback" : "public";
  }
  const classes = addresses.map(classifyIpAddress);
  if (!localhostName) return worstClass(classes);
  const elsewhere = classes.filter((cls) => cls !== "loopback");
  return elsewhere.length > 0 ? worstClass(elsewhere) : "loopback";
}

export interface McpTrust {
  /** The configured server URL — trusted as typed. */
  serverUrl: URL;
  /** Class of the configured host (resolved once). */
  serverClass: HostClass;
}

export async function resolveMcpTrust(
  serverUrl: string | URL,
  resolveHost: ResolveHost = defaultResolveHost
): Promise<McpTrust> {
  const url = new URL(String(serverUrl));
  return { serverUrl: url, serverClass: await resolvedClass(url.hostname, resolveHost) };
}

/** Class of a configured server URL; a name that cannot be resolved counts as public. */
export async function serverHostClass(
  serverUrl: string | URL,
  resolveHost?: ResolveHost
): Promise<HostClass> {
  try {
    return (await resolveMcpTrust(serverUrl, resolveHost)).serverClass;
  } catch (error) {
    noteSuppressedError("mcp-url-guard.serverHostClass", error, "probe");
    return "public";
  }
}

function isTrustedHost(url: URL, trust: McpTrust): boolean {
  return bareHost(url.hostname) === bareHost(trust.serverUrl.hostname);
}

/**
 * Throws {@link McpUrlGuardError} when `target` may not be fetched under
 * `trust`. Exported for the preflight report and tests.
 */
export async function assertMcpOutboundUrl(
  target: URL,
  trust: McpTrust,
  resolveHost: ResolveHost = defaultResolveHost
): Promise<void> {
  const href = target.toString();
  if (target.protocol !== "http:" && target.protocol !== "https:") {
    throw new McpUrlGuardError(href, `scheme ${target.protocol} is not allowed`);
  }
  if (target.username || target.password) {
    throw new McpUrlGuardError(href, "embedded URL credentials are not allowed");
  }
  // The user typed this host: its own scheme and address space are theirs.
  if (isTrustedHost(target, trust)) {
    if (target.protocol === "http:" && trust.serverUrl.protocol === "https:") {
      throw new McpUrlGuardError(href, "the server was configured with https");
    }
    return;
  }
  const cls = await resolvedClass(target.hostname, resolveHost);
  if (cls === "metadata") {
    throw new McpUrlGuardError(href, "cloud metadata addresses are never reachable");
  }
  if (target.protocol !== "https:" && cls !== "loopback") {
    throw new McpUrlGuardError(href, "discovered OAuth/MCP endpoints must use https");
  }
  if (cls !== "public" && trust.serverClass === "public") {
    throw new McpUrlGuardError(href, `a public MCP server may not send Mokun to a ${cls} address`);
  }
}

type DialAddress = { address: string; family: number };
type DialLookupCallback = (
  error: NodeJS.ErrnoException | null,
  address: string | DialAddress[],
  family?: number
) => void;
type DialLookup = (hostname: string, options: object, callback: DialLookupCallback) => void;

/** The global `fetch` takes undici's `dispatcher`; its lib type names undici-types' `Dispatcher`, which the installed `Agent` is not declared as. */
const fetchWithDispatcher = fetch as unknown as (
  url: string | URL,
  init: Omit<RequestInit, "dispatcher"> & { dispatcher: Agent }
) => Promise<Response>;

/** Node's `dns.lookup` as undici's connect option calls it: node's overloads type only some of the callback shapes it answers with. */
const nodeLookup: DialLookup = (hostname, options, callback) =>
  dnsLookup(hostname, options, callback);

/**
 * The `lookup` a connection uses to find the address it dials. It refuses cloud
 * metadata for every host (the trusted one included) and, under a public trust,
 * every other non-public address, judged on the address actually returned to the
 * socket. IP literals skip lookup and are covered by the URL check itself.
 */
export function createDialGuard(
  getTrust: () => McpTrust | null,
  resolve: DialLookup = nodeLookup
): DialLookup {
  return (hostname, options, callback) => {
    resolve(hostname, options, (error, address, family) => {
      if (error) return callback(error, address, family);
      const trust = getTrust();
      const addresses = typeof address === "string" ? [address] : address.map((a) => a.address);
      const refused = !trust
        ? "no trust established"
        : addresses
            .map(classifyIpAddress)
            .find(
              (cls) => cls === "metadata" || (cls !== "public" && trust.serverClass === "public")
            );
      if (refused) {
        const blocked = new McpUrlGuardError(
          hostname,
          `resolved to a ${refused} address at connect time`
        );
        return callback(Object.assign(blocked, { code: "ECONNREFUSED" }), address, family);
      }
      return callback(null, address, family);
    });
  };
}

const PUBLIC_ONLY_TRUST: McpTrust = {
  serverUrl: new URL("https://public.invalid/"),
  serverClass: "public"
};
let publicDispatcher: Agent | undefined;

/**
 * The undici dispatcher for fetches whose target a model chose: every
 * connection is dialed only to a public address, judged at connect time.
 * Pass it to the GLOBAL fetch (`{ dispatcher }`), not undici's own.
 */
export function publicOnlyDispatcher(): Agent {
  publicDispatcher ??= new Agent({ connect: { lookup: createDialGuard(() => PUBLIC_ONLY_TRUST) } });
  return publicDispatcher;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const CREDENTIAL_HEADERS = [
  "authorization",
  "cookie",
  "proxy-authorization",
  "mcp-session-id",
  "last-event-id"
];
export const MAX_MCP_REDIRECTS = 5; // @provenance cap

function stripConfigHeaders(
  headers: Headers,
  configHeaders: Record<string, string> | undefined
): void {
  for (const [name, value] of Object.entries(configHeaders ?? {})) {
    if (headers.get(name) === value) headers.delete(name);
  }
}

function nextHopInit(init: RequestInit, status: number, from: URL, to: URL): RequestInit {
  if (from.protocol === "https:" && to.protocol !== "https:") {
    throw new McpUrlGuardError(to.toString(), "an https request cannot redirect to http");
  }
  const headers = new Headers(init.headers);
  const method = (init.method ?? "GET").toUpperCase();
  const toGet =
    status === 303 ? method !== "HEAD" : (status === 301 || status === 302) && method === "POST";
  if (from.origin !== to.origin) {
    for (const name of CREDENTIAL_HEADERS) headers.delete(name);
    if (!toGet && init.body != null) {
      throw new McpUrlGuardError(
        to.toString(),
        "a request body is never re-sent to another origin"
      );
    }
  }
  if (toGet) {
    headers.delete("content-type");
    headers.delete("content-length");
    return { ...init, method: "GET", body: null, headers, redirect: "manual" };
  }
  return { ...init, headers, redirect: "manual" };
}

export interface GuardedMcpFetchOptions {
  serverUrl: string | URL;
  /** Static headers from the server config — sent only to the trusted origin. */
  configHeaders?: Record<string, string>;
  baseFetch?: FetchLike;
  resolveHost?: ResolveHost;
  maxRedirects?: number;
}

/** A `fetch` for MCP transports + OAuth that enforces the rule above on every hop. */
export function createGuardedMcpFetch(options: GuardedMcpFetchOptions): FetchLike {
  const resolveHost = options.resolveHost ?? defaultResolveHost;
  const maxRedirects = options.maxRedirects ?? MAX_MCP_REDIRECTS;
  let trustPromise: Promise<McpTrust> | null = null;
  let settledTrust: McpTrust | null = null;
  const trust = (): Promise<McpTrust> => {
    trustPromise ??= resolveMcpTrust(options.serverUrl, resolveHost).then((resolved) => {
      settledTrust = resolved;
      return resolved;
    });
    return trustPromise;
  };
  let dispatcher: Agent | null = null;
  const baseFetch: FetchLike =
    options.baseFetch ??
    ((url, init) => {
      dispatcher ??= new Agent({ connect: { lookup: createDialGuard(() => settledTrust) } });
      // The global fetch (not undici's own): the MCP SDK checks `instanceof Response` on the global class.
      return fetchWithDispatcher(url, { ...init, dispatcher });
    });

  return async (input, init) => {
    const resolvedTrust = await trust();
    let current = new URL(String(input));
    let currentInit: RequestInit = { ...init, redirect: "manual" };
    for (let hop = 0; ; hop += 1) {
      await assertMcpOutboundUrl(current, resolvedTrust, resolveHost);
      if (current.origin !== resolvedTrust.serverUrl.origin && options.configHeaders) {
        const headers = new Headers(currentInit.headers);
        stripConfigHeaders(headers, options.configHeaders);
        currentInit = { ...currentInit, headers };
      }
      const response = await baseFetch(current, currentInit);
      const location = response.headers.get("location");
      if (!REDIRECT_STATUSES.has(response.status) || !location) return response;
      await response.body?.cancel().catch((error: unknown) => {
        console.debug?.("[mcp-url-guard] redirect body cancel failed:", error);
      });
      if (hop >= maxRedirects) {
        throw new McpUrlGuardError(current.toString(), `more than ${maxRedirects} redirects`);
      }
      const next = new URL(location, current);
      currentInit = nextHopInit(currentInit, response.status, current, next);
      current = next;
    }
  };
}
