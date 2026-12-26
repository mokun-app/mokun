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
import { isIP } from "node:net";
import { Agent } from "undici";

import { noteSuppressedError } from "./unknown-error.js";
import {
  type HostClass,
  classifyHostname,
  bareHost,
  METADATA_HOSTNAMES,
  classifyIpAddress
} from "./host-address-class.js";

export type FetchLike = (url: string | URL, init?: RequestInit) => Promise<Response>;

export class McpUrlGuardError extends Error {
  constructor(url: string, detail: string) {
    super(`Blocked MCP request to ${url}: ${detail}`);
    this.name = "McpUrlGuardError";
  }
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
