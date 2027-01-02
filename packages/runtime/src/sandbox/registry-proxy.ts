/**
 * The sandboxed shell's only way out: a local HTTP(S)
 * proxy that tunnels to the package registry hosts, once the user allowed
 * package downloads (`PACKAGE_DOWNLOADS`), and refuses everything else. Seatbelt cannot filter by hostname, but it can allow exactly one
 * localhost port — so the profile admits this proxy and nothing more, and the
 * spawn env points every proxy-aware client (npm, pip, cargo, go, git over
 * HTTPS, curl, Node with `NODE_USE_ENV_PROXY`) at it. Any other host is a
 * `403` naming the allowlist; full network stays a per-command `escalate`.
 *
 * Linux bwrap shells reach the same proxy through a Unix socket
 * (`ensureRegistryProxySocket` + `linux-registry-bridge.ts`).
 *
 * Only ports 443 and 80 are tunnelled. The proxy is process-wide, started by
 * `prepareShellSandboxForWorkspace` (spawn sites are sync) and never blocks a
 * spawn: until it listens, a sandboxed shell is simply offline as before.
 */

import { mkdtempSync, rmSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";

import { PACKAGE_DOWNLOADS, PACKAGE_REGISTRY_HOSTS } from "./network-policy.js";
import { classifyHostname } from "../utils/host-address-class.js";
import { createDialGuard, type McpTrust } from "../utils/url-guard.js";
import { opClass, startLearnedDeadline } from "../utils/learned-deadline.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import {
  normalizeProxyHost,
  proxyTokenOf,
  isGrantedHost,
  noteRefusal,
  PROXY_USER
} from "./registry-proxy-grants.js";

const ALLOWED_PORTS = new Set([443, 80]);

/**
 * The connect deadline until samples exist.
 * @provenance prior
 */
const UPSTREAM_CONNECT_PRIOR_MS = 15_000;
/** @provenance cap — the most one hung peer may cost a connect. */
const UPSTREAM_CONNECT_CEILING_MS = 60_000;

const trustOf = (serverClass: McpTrust["serverClass"]): McpTrust => ({
  serverUrl: new URL("https://upstream.invalid"),
  serverClass
});
const REGISTRY_TRUST = trustOf("public");
const GRANTED_TRUST = trustOf("private");

/**
 * Dial guards, judged at the address the socket connects to. A built-in
 * registry name is a public host, so one that resolves into loopback, private,
 * link-local or metadata space is refused. A host the user granted may be an
 * internal registry; only cloud metadata stays out of reach for it.
 */
export const registryLookup = createDialGuard(() => REGISTRY_TRUST);
export const grantedLookup = createDialGuard(() => GRANTED_TRUST);

/** The same rule for a host spelled as an address or a reserved name, which skips the lookup. */
export function isReachableUpstreamHost(host: string, granted: boolean): boolean {
  const cls = classifyHostname(host);
  return granted ? cls !== "metadata" : cls === "public";
}

/** Bound a fresh upstream socket's connect with the learned deadline; a cut destroys it. */
export function boundUpstreamConnect(socket: net.Socket, host: string): void {
  const run = startLearnedDeadline({
    key: opClass("registry-proxy", "connect", host),
    priorMs: UPSTREAM_CONNECT_PRIOR_MS,
    ceilingMs: UPSTREAM_CONNECT_CEILING_MS
  });
  socket.setTimeout(run.deadline.ms);
  socket.once("connect", () => {
    run.settle("ok");
    socket.setTimeout(0);
  });
  socket.once("timeout", () => {
    run.settle("timeout");
    socket.destroy(new Error("upstream connect timed out"));
  });
  socket.once("error", () => run.settle("error"));
}

/** Exactly a listed download host (case-insensitive, trailing dot ignored). */
export function isRegistryHostAllowed(rawHost: string): boolean {
  const host = normalizeProxyHost(rawHost);
  return host !== undefined && (PACKAGE_REGISTRY_HOSTS as readonly string[]).includes(host);
}

const DOWNLOAD_METHODS = new Set(["GET", "HEAD"]);

/**
 * A request the proxy can see (plain HTTP): downloads only. GET/HEAD, and
 * POST solely for the smart-HTTP fetch endpoint `git-upload-pack` (git
 * clone/fetch); publish, push (`git-receive-pack`), login and every other
 * write is refused. HTTPS goes through CONNECT, whose method and path are
 * inside TLS — there the exact host list is the only control.
 */
export function isRegistryRequestAllowed(method: string, host: string, pathname: string): boolean {
  if (!isRegistryHostAllowed(host)) return false;
  const verb = method.toUpperCase();
  if (DOWNLOAD_METHODS.has(verb)) return true;
  return verb === "POST" && pathname.endsWith("/git-upload-pack");
}

/** Whether the client may download from the listed registry `host`: its token needs the user's yes. */
function isOpenRegistry(host: string, token: string | undefined): boolean {
  return isRegistryHostAllowed(host) && isGrantedHost(PACKAGE_DOWNLOADS, token);
}

/** Remembers what a yes would have to open: the downloads for a closed registry, else the host. */
function noteRefusedHost(token: string | undefined, host: string): void {
  const closedRegistry = isRegistryHostAllowed(host) && !isOpenRegistry(host, token);
  noteRefusal(token, closedRegistry ? PACKAGE_DOWNLOADS : host);
}

function refusal(host: string, token: string | undefined): string {
  if (isRegistryHostAllowed(host) && !isOpenRegistry(host, token)) {
    return `Downloading packages from ${host} needs the user's permission in this project. Run the command with escalate=true: the user is asked, and the sandbox stays on.`;
  }
  return `${host} is outside the sandbox's registry allowlist (package registries only). Run the command with escalate=true for full network.`;
}

function methodRefusal(method: string, host: string): string {
  return `${method} to ${host} is refused: the sandbox's registry access is download-only. Run the command with escalate=true for full network.`;
}

function splitHostPort(target: string, defaultPort: number): { host: string; port: number } {
  const match = /^\[?([^\]]+?)\]?(?::(\d+))?$/.exec(target);
  return { host: match?.[1] ?? target, port: match?.[2] ? Number(match[2]) : defaultPort };
}

/** One plain-HTTP request through the proxy: allowed downloads are forwarded. */
function forwardRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
  const token = proxyTokenOf(req.headers["proxy-authorization"]);
  // Plain HTTP through the proxy: an absolute URL in the request line.
  let target: URL;
  try {
    target = new URL(req.url ?? "");
  } catch {
    res.writeHead(400).end("absolute URL required");
    return;
  }
  const port = target.port ? Number(target.port) : 80;
  const granted = isGrantedHost(target.hostname, token);
  if (
    target.protocol !== "http:" ||
    !ALLOWED_PORTS.has(port) ||
    !(granted || isOpenRegistry(target.hostname, token)) ||
    !isReachableUpstreamHost(target.hostname, granted)
  ) {
    noteRefusedHost(token, target.hostname);
    res.writeHead(403, { "content-type": "text/plain" }).end(refusal(target.hostname, token));
    return;
  }
  const method = req.method ?? "GET";
  if (!granted && !isRegistryRequestAllowed(method, target.hostname, target.pathname)) {
    res
      .writeHead(403, { "content-type": "text/plain" })
      .end(methodRefusal(method, target.hostname));
    req.resume();
    return;
  }
  // The chat's token is for this proxy alone; the origin never sees it.
  const headers = { ...req.headers };
  delete headers["proxy-authorization"];
  const upstream = http.request(
    {
      host: target.hostname,
      port,
      method: req.method,
      path: `${target.pathname}${target.search}`,
      headers,
      lookup: granted ? grantedLookup : registryLookup
    },
    (upstreamRes) => {
      res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
      upstreamRes.pipe(res);
    }
  );
  upstream.on("socket", (socket) => boundUpstreamConnect(socket, target.hostname));
  upstream.on("error", () => {
    if (!res.headersSent) res.writeHead(502);
    res.end();
  });
  req.pipe(upstream);
}

/** One CONNECT tunnel: an allowed host and port are piped through, anything else is a 403. */
function openTunnel(req: http.IncomingMessage, client: net.Socket, head: Buffer): void {
  const { host, port } = splitHostPort(req.url ?? "", 443);
  const token = proxyTokenOf(req.headers["proxy-authorization"]);
  client.on("error", () => client.destroy());
  const granted = isGrantedHost(host, token);
  if (
    !ALLOWED_PORTS.has(port) ||
    !(granted || isOpenRegistry(host, token)) ||
    !isReachableUpstreamHost(host, granted)
  ) {
    noteRefusedHost(token, host);
    client.end(`HTTP/1.1 403 Forbidden\r\ncontent-type: text/plain\r\n\r\n${refusal(host, token)}`);
    return;
  }
  const upstream = net.connect(
    { port, host, lookup: granted ? grantedLookup : registryLookup },
    () => {
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head.length > 0) upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    }
  );
  boundUpstreamConnect(upstream, host);
  upstream.on("error", () => {
    if (client.writable) client.end("HTTP/1.1 502 Bad Gateway\r\n\r\n");
    client.destroy();
  });
  client.on("close", () => upstream.destroy());
}

export function createRegistryProxy(): http.Server {
  const server = http.createServer(forwardRequest);
  server.on("connect", openTunnel);
  server.on("clientError", (_error, socket) => socket.destroy());
  return server;
}

let running: { server: http.Server; port: number } | null = null;
let starting: Promise<number | undefined> | null = null;

function listenOn(server: http.Server, port: number): Promise<number | undefined> {
  return new Promise((resolve) => {
    const onError = (error: NodeJS.ErrnoException) => {
      if (error.code !== "EADDRINUSE") {
        console.warn(`[shell-sandbox] registry proxy unavailable: ${error.message}`);
      }
      resolve(undefined);
    };
    server.once("error", onError);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", onError);
      const address = server.address();
      resolve(typeof address === "object" && address ? address.port : undefined);
    });
  });
}

/**
 * Start the process-wide proxy once; resolves its port (undefined when it
 * cannot listen). `ports`, highest first, are the only ones a fence lets the
 * shell reach (the Windows sandbox's loopback permit); otherwise any free port.
 */
export function ensureRegistryProxy(ports: readonly number[] = [0]): Promise<number | undefined> {
  if (running) return Promise.resolve(running.port);
  starting ??= (async () => {
    const server = createRegistryProxy();
    for (const candidate of ports) {
      const port = await listenOn(server, candidate);
      if (port === undefined) continue;
      server.unref();
      running = { server, port };
      return port;
    }
    server.close();
    starting = null;
    return undefined;
  })();
  return starting;
}

/** The listening proxy's port, if it is up (spawn sites are sync). */
export function registryProxyPort(): number | undefined {
  return running?.port;
}

/**
 * Unix socket paths are capped near 104 bytes (macOS) / 108 (Linux).
 * @provenance external
 */
const MAX_SOCKET_BASE_LENGTH = 70;

/** Where the socket's private folder goes: the temp dir, or `/tmp` when that is too long. */
export function registryProxySocketBase(tmpDir: string): string {
  return tmpDir.length <= MAX_SOCKET_BASE_LENGTH ? tmpDir : "/tmp";
}

let runningSocket: { server: http.Server; socketPath: string } | null = null;
let startingSocket: Promise<string | undefined> | null = null;

/**
 * Linux: the same proxy on a Unix socket in a private temp folder — a bwrap
 * shell (`--unshare-net`) cannot reach host TCP, but a socket file bound into
 * the sandbox it can (`linux-registry-bridge.ts`). Resolves the socket path
 * (undefined when it cannot listen: shells stay offline).
 */
export function ensureRegistryProxySocket(): Promise<string | undefined> {
  if (runningSocket) return Promise.resolve(runningSocket.socketPath);
  startingSocket ??= new Promise<string | undefined>((resolve) => {
    let socketPath: string;
    try {
      const dir = mkdtempSync(path.join(registryProxySocketBase(os.tmpdir()), "mokun-proxy-"));
      process.once("exit", () => rmSync(dir, { recursive: true, force: true }));
      socketPath = path.join(dir, "registry.sock");
    } catch (error) {
      console.warn(
        `[shell-sandbox] registry proxy socket unavailable: ${unknownErrorMessage(error)}`
      );
      startingSocket = null;
      resolve(undefined);
      return;
    }
    const server = createRegistryProxy();
    server.once("error", (error) => {
      console.warn(`[shell-sandbox] registry proxy socket unavailable: ${error.message}`);
      startingSocket = null;
      resolve(undefined);
    });
    server.listen(socketPath, () => {
      server.unref();
      runningSocket = { server, socketPath };
      resolve(socketPath);
    });
  });
  return startingSocket;
}

/** The listening proxy socket, if it is up (spawn sites are sync). */
export function registryProxySocketPath(): string | undefined {
  return runningSocket?.socketPath;
}

/**
 * Env that routes proxy-aware clients through the registry proxy. With a
 * `token` the URL carries it as the password, which identifies the chat to the
 * proxy (its grants, its refusals). git holds the password back until a proxy
 * asks for it, which this one never does: the method named here makes it send
 * the password at once.
 */
export function registryProxyEnv(port: number, token?: string): Record<string, string> {
  const url = `http://${token ? `${PROXY_USER}:${token}@` : ""}127.0.0.1:${port}`;
  return {
    HTTP_PROXY: url,
    HTTPS_PROXY: url,
    http_proxy: url,
    https_proxy: url,
    ALL_PROXY: url,
    NO_PROXY: "localhost,127.0.0.1,::1",
    no_proxy: "localhost,127.0.0.1,::1",
    npm_config_proxy: url,
    npm_config_https_proxy: url,
    NODE_USE_ENV_PROXY: "1",
    ...(token ? { GIT_HTTP_PROXY_AUTHMETHOD: "basic" } : {})
  };
}
