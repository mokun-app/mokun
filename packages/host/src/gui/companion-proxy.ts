// ── The phone's way to the runtime that hosts its chat ─────────────────────
// The phone talks to the gateway only (TLS, pairing, audit, lockout live there,
// `companion-gateway.ts`), which hosts no conversation: every chat has one writer on
// the Mac. The gateway forwards a paired phone's calls — HTTP and WebSocket — to the
// loopback listener that runtime published in its lease, with the lease's token in
// place of the phone's:
// - `/code/<projectId>/…` to the code runtime of that repo, while "Allow code chats
//   from the iPhone" is on (read per request and per frame of an open socket);
// - every other `/api/…` route and the root socket to the Mac's chat runtime, with
//   the code chats of the shared store screened out while that switch is off
//   (`companion-hidden-chats.ts`). The gateway's own routes (`/health`, `/api/companion/…`) and the actions it answers
//   itself (`COMPANION_GATEWAY_METHODS`) stay here; every other route and socket,
//   and anything a client other than a paired phone asks for, is refused.
// A chat runtime that is not running is asked for through the wake queue.
import type { IncomingMessage, ServerResponse } from "node:http";
import { WebSocket, type RawData } from "ws";

import {
  COMPANION_GATEWAY_METHODS,
  noteSuppressedError,
  readIpcActionBody,
  type IpcClientIdentity,
  type IpcErrorReason,
  type IpcRouteExtension,
  type IpcRouteServer
} from "@mokun/runtime";

import {
  actionMethodOf,
  bridgeSocket,
  forwardHttp,
  sendJson,
  type ProxyAuditEvent,
  type ProxyLeg
} from "./companion-proxy-transport.js";
import { actionIdOf, hiddenChatScreen, type HiddenChatScreen } from "@mokun/runtime";
import {
  findPhoneListenerLease,
  type PhoneListenerLease,
  type PhoneListenerMode
} from "@mokun/runtime";
import { probeIncumbentHealth, type IncumbentHealthProbe } from "./lockfile-reaper.js";

export const CODE_PROXY_PREFIX = "/code/";

/** `hashWorkspace` output: sixteen hex digits. */
const PROJECT_ID = /^[0-9a-f]{16}$/;

export interface ProxyTarget {
  mode: PhoneListenerMode;
  projectId: string;
  /** What the hosting runtime is asked for, query included. */
  upstream: string;
  /** The path the hosting runtime serves, without the query. */
  rest: string;
}

/** The routes a phone may reach on the hosting runtime (its listener serves nothing else). */
function isForwardedPath(target: ProxyTarget): boolean {
  // The microphone route is for clients without on-device recognition; a phone recognizes on its own.
  const api =
    target.rest.startsWith("/api/") &&
    !target.rest.startsWith("/api/companion/") &&
    !target.rest.startsWith("/api/speech/talk/");
  // The chat runtime's `/health` would shadow the companion's own, which names its endpoints.
  return api || (target.mode === "code" && target.rest === "/health");
}

/**
 * `/code/<projectId>/<rest>?<query>` as a request to that code runtime, any other URL as
 * one to the chat runtime (`chatProjectId`); null for a malformed URL or project id.
 */
export function parseProxyTarget(
  rawUrl: string | undefined,
  chatProjectId: string
): ProxyTarget | null {
  const raw = rawUrl ?? "/";
  let url: URL;
  try {
    url = new URL(raw, "http://proxy.invalid");
  } catch (error) {
    noteSuppressedError("companion-proxy.parse", error, "probe");
    return null;
  }
  // Decided on the URL as sent: a `/code/` URL that normalizes elsewhere is refused, not rerouted.
  if (!raw.startsWith(CODE_PROXY_PREFIX)) {
    return {
      mode: "chat",
      projectId: chatProjectId,
      rest: url.pathname,
      upstream: `${url.pathname}${url.search}`
    };
  }
  const match = /^\/code\/([^/]+)(\/.*)?$/.exec(url.pathname);
  const projectId = match?.[1] ?? "";
  if (!PROJECT_ID.test(projectId)) return null;
  const rest = match?.[2] ?? "/";
  return { mode: "code", projectId, rest, upstream: `${rest}${url.search}` };
}

export type ProxyRefusal =
  | { status: 403; body: { error: "code_chats_disabled" } }
  | {
      status: 503;
      body: { error: "runtime_not_running" | "runtime_unhealthy"; projectId: string };
    };

export interface CompanionProxyHost {
  allowCodeChats(): boolean;
  /** The stored code conversations: what the chat runtime must not show while code chats are off. */
  codeChatIds(): ReadonlySet<string>;
  /** The chat runtime's workspace hash: it serves the chat workspace the phone runtime runs in. */
  chatProjectId: string;
  /** Asks the Mac app for the chat runtime (the wake queue). */
  wakeChat(): void;
  /** Test seam — production uses `findPhoneListenerLease`. Defaults to the lease directory; injectable for tests. */
  findLease?: (projectId: string, mode: PhoneListenerMode) => PhoneListenerLease | null;
  probe?: (lease: PhoneListenerLease) => Promise<IncumbentHealthProbe>;
  /** Connection and approval audit (the companion audit log). */
  audit?: (event: ProxyAuditEvent) => void;
}

/**
 * How long a healthy answer from a hosting runtime is trusted before it is probed again.
 * @provenance design
 */
const HEALTH_TTL_MS = 10_000;

type Resolved = { leg: ProxyLeg } | { refusal: ProxyRefusal };

export interface CompanionProxy extends IpcRouteExtension {
  /** Tells every phone on the chat runtime to list its chats again. */
  announceListChange(): void;
}

/** Where one request goes: the hosting runtime's lease and how the switch screens it. */
function proxyLegOf(
  host: CompanionProxyHost,
  target: ProxyTarget,
  lease: PhoneListenerLease
): ProxyLeg {
  return {
    lease,
    upstream: target.upstream,
    label: target.mode === "chat" ? "chat" : `code ${target.projectId}`,
    allowed: target.mode === "chat" ? () => true : () => host.allowCodeChats(),
    frameScreen: () => screenFor(host, target)?.cleared,
    audit: host.audit
  };
}

/** Read per request and per frame, so the switch holds for a phone that is already connected. */
function screenFor(host: CompanionProxyHost, target: ProxyTarget): HiddenChatScreen | undefined {
  return target.mode === "chat" && !host.allowCodeChats()
    ? hiddenChatScreen(host.codeChatIds())
    : undefined;
}

/** Finds the hosting runtime of a target; a healthy answer is remembered for `HEALTH_TTL_MS`. */
function createLegResolver(host: CompanionProxyHost): (target: ProxyTarget) => Promise<Resolved> {
  const healthy = new Map<string, number>();
  const findLease = host.findLease ?? findPhoneListenerLease;
  const probe =
    host.probe ?? ((lease) => probeIncumbentHealth({ port: lease.port, authToken: lease.token }));
  async function resolve(target: ProxyTarget): Promise<Resolved> {
    const { projectId, mode } = target;
    if (mode === "code" && !host.allowCodeChats()) {
      return { refusal: { status: 403, body: { error: "code_chats_disabled" } } };
    }
    const lease = findLease(projectId, mode);
    if (!lease) {
      if (mode === "chat") host.wakeChat();
      return { refusal: { status: 503, body: { error: "runtime_not_running", projectId } } };
    }
    const key = `${lease.port}:${lease.token}`;
    if ((healthy.get(key) ?? 0) > Date.now()) return { leg: proxyLegOf(host, target, lease) };
    const health = await probe(lease);
    // A live lease whose runtime is too busy to answer in time (a turn starting, a large
    // load) is still the owner: forward and let the request wait, without trusting it longer.
    if (health.timedOut) return { leg: proxyLegOf(host, target, lease) };
    if (!health.ok || !health.compatible) {
      healthy.delete(key);
      return { refusal: { status: 503, body: { error: "runtime_unhealthy", projectId } } };
    }
    healthy.set(key, Date.now() + HEALTH_TTL_MS);
    return { leg: proxyLegOf(host, target, lease) };
  }
  return resolve;
}

interface ProxyRoutes {
  resolve: (target: ProxyTarget) => Promise<Resolved>;
  screenFor: (target: ProxyTarget) => HiddenChatScreen | undefined;
}

/** One forwarded HTTP request; false leaves it to the gateway's own routes. */
async function proxyHttp(
  chatProjectId: string,
  routes: ProxyRoutes,
  [req, res, url, identity, server]: Parameters<NonNullable<IpcRouteExtension["http"]>>
): Promise<boolean> {
  const target = parseProxyTarget(req.url ?? url.pathname, chatProjectId);
  // The gateway's own route; it serves nothing else of a runtime, and only a phone is forwarded.
  if (target?.mode === "chat" && target.rest === "/health") return false;
  if (!target || identity.kind !== "device" || !isForwardedPath(target)) {
    sendJson(res, 404, { error: "Not found" });
    return true;
  }
  if (target.rest === "/api/action" && req.method === "POST") {
    await forwardAction(req, res, identity, server, target, routes);
    return true;
  }
  const screen = routes.screenFor(target);
  if (screen?.namedByUrl(target.upstream)) {
    sendJson(res, 404, { error: "Not found" });
    return true;
  }
  const resolved = await routes.resolve(target);
  if ("refusal" in resolved) sendJson(res, resolved.refusal.status, resolved.refusal.body);
  else {
    const state = target.rest === "/api/state" ? screen?.cleared : undefined;
    forwardHttp(resolved.leg, req, res, identity, undefined, state);
  }
  return true;
}

/** One phone socket: queued until its hosting runtime is known, then bridged. */
function proxySocket(
  chatProjectId: string,
  chatSockets: Set<WebSocket>,
  resolve: ProxyRoutes["resolve"],
  [ws, req, identity]: Parameters<NonNullable<IpcRouteExtension["websocket"]>>
): boolean {
  const target = parseProxyTarget(req.url, chatProjectId);
  if (!target || identity.kind !== "device") {
    ws.close(4403, "Forbidden");
    return true;
  }
  if (target.mode === "chat") {
    chatSockets.add(ws);
    ws.on("close", () => chatSockets.delete(ws));
  }
  const queued: Array<{ data: RawData; isBinary: boolean }> = [];
  ws.on("message", (data, isBinary) => queued.push({ data, isBinary }));
  void resolve(target).then((resolved) => {
    if ("refusal" in resolved) {
      ws.close(resolved.refusal.status === 403 ? 4403 : 4503, resolved.refusal.body.error);
    } else {
      bridgeSocket(resolved.leg, ws, req, identity, queued);
    }
  });
  return true;
}

export function createCompanionProxy(host: CompanionProxyHost): CompanionProxy {
  const chatSockets = new Set<WebSocket>();
  const routes: ProxyRoutes = {
    resolve: createLegResolver(host),
    screenFor: (target) => screenFor(host, target)
  };
  return {
    http: (...request) => proxyHttp(host.chatProjectId, routes, request),
    websocket: (...socket) => proxySocket(host.chatProjectId, chatSockets, routes.resolve, socket),
    announceListChange: () => {
      for (const ws of chatSockets) {
        if (ws.readyState === WebSocket.OPEN) ws.send('{"type":"sessionListUpdated"}');
      }
    }
  };
}

/** An action call: answered here when it is one of the companion's own, else relayed as read. */
async function forwardAction(
  req: IncomingMessage,
  res: ServerResponse,
  identity: IpcClientIdentity,
  server: IpcRouteServer,
  target: ProxyTarget,
  legs: ProxyRoutes
): Promise<void> {
  const body = await readIpcActionBody(req, res);
  if (body === null) return;
  const method = actionMethodOf(body)?.method;
  if (target.mode === "chat" && method !== undefined && COMPANION_GATEWAY_METHODS.has(method)) {
    await server.answerAction(body);
    return;
  }
  const screen = legs.screenFor(target);
  const hidden = screen?.namedByBody(body);
  if (hidden) {
    sendNotOpen(res, body, hidden);
    return;
  }
  const resolved = await legs.resolve(target);
  if ("refusal" in resolved) sendJson(res, resolved.refusal.status, resolved.refusal.body);
  else forwardHttp(resolved.leg, req, res, identity, body, screen?.cleared);
}

/**
 * The answer for a chat that does not exist, as the hosting runtime words it for an id
 * it has no chat under: what the apps already read as a gone chat.
 */
function sendNotOpen(res: ServerResponse, body: string, sessionId: string): void {
  const message = `Session ${sessionId} is not open in this runtime`;
  const error = { code: 404, message, reason: "session_not_open" satisfies IpcErrorReason };
  sendJson(res, 404, { id: actionIdOf(body), error });
}
