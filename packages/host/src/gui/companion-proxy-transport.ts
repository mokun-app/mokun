// ── Moving a phone request to the runtime that hosts it ─────────────────────
// The wire half of the phone runtime's proxy (`companion-proxy.ts`): one HTTP request
// or one WebSocket, relayed to a loopback listener with the listener's token in place
// of the phone's, and the approvals it carries written to the companion audit log.
import http, {
  type IncomingMessage,
  type OutgoingHttpHeaders,
  type ServerResponse
} from "node:http";
import { WebSocket, type RawData } from "ws";

import {
  COMPANION_APPROVAL_METHODS,
  approvalAuditDetail,
  noteSuppressedError,
  STATE_FRAME_HIGH_WATER_BYTES,
  STATE_FRAME_RESYNC_LOW_WATER_BYTES,
  STATE_FRAME_RESYNC_POLL_MS,
  STATE_FRAME_STUCK_EVICT_MS,
  type IpcClientIdentity
} from "@mokun/runtime";

import type { PhoneListenerLease } from "@mokun/runtime";

export interface ProxyAuditEvent {
  type: "ws_connect" | "ws_disconnect" | "approval";
  remote: string;
  at: number;
  detail?: string;
  device?: string;
}

/** One relayed request: where it goes and how the audit log names its runtime. */
export interface ProxyLeg {
  lease: PhoneListenerLease;
  /** What the listener is asked for, query included. */
  upstream: string;
  /** `chat` or `code <projectId>`: the runtime the audit lines name. */
  label: string;
  /** Re-read on every frame of an open socket: false closes it. */
  allowed(): boolean;
  /**
   * Asked per frame for the phone: what rewrites it (null withholds it); none: the frame
   * leaves as sent.
   */
  frameScreen?: (() => ((frame: string) => string | null) | undefined) | undefined;
  audit?: ((event: ProxyAuditEvent) => void) | undefined;
}

const HEADERS_FORWARDED = [
  "content-type",
  "content-length",
  "accept",
  "range",
  "if-none-match",
  "if-modified-since",
  "x-mokun-ui-locale"
] as const;

export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

function upstreamHeaders(source: IncomingMessage["headers"], token: string): OutgoingHttpHeaders {
  const headers: OutgoingHttpHeaders = { "x-mokun-token": token };
  for (const name of HEADERS_FORWARDED) {
    const value = source[name];
    if (value !== undefined) headers[name] = Array.isArray(value) ? value.join(", ") : value;
  }
  return headers;
}

/** The method an action body names, or undefined when it names none. */
export function actionMethodOf(body: string): { method: string; params: unknown } | undefined {
  try {
    const parsed: unknown = JSON.parse(body);
    if (typeof parsed !== "object" || parsed === null) return undefined;
    const { method, params } = parsed as { method?: unknown; params?: unknown };
    return typeof method === "string" ? { method, params } : undefined;
  } catch (error) {
    noteSuppressedError("companion-proxy-transport.actionMethodOf", error, "probe");
    return undefined;
  }
}

function auditApproval(
  leg: ProxyLeg,
  req: IncomingMessage,
  identity: IpcClientIdentity,
  body: string
): void {
  if (!leg.audit || identity.kind !== "device") return;
  const action = actionMethodOf(body);
  if (!action || !COMPANION_APPROVAL_METHODS.has(action.method)) return;
  leg.audit({
    type: "approval",
    remote: req.socket?.remoteAddress ?? "unknown",
    at: Date.now(),
    detail: `${leg.label} ${approvalAuditDetail(action.method, action.params)}`,
    device: identity.name
  });
}

/** A socket frame's bytes as text, whichever form the socket library delivered them in. */
function frameText(data: RawData): string {
  if (Array.isArray(data)) return Buffer.concat(data).toString("utf8");
  return (Buffer.isBuffer(data) ? data : Buffer.from(data)).toString("utf8");
}

/** Reads the listener's whole reply and sends it on as `rewrite` returns it. */
function relayRewritten(
  reply: IncomingMessage,
  res: ServerResponse,
  headers: IncomingMessage["headers"],
  rewrite: (text: string) => string | null
): void {
  const chunks: Buffer[] = [];
  reply.on("data", (chunk: Buffer) => chunks.push(chunk));
  reply.on("error", () => res.destroy());
  reply.on("end", () => {
    const out = rewrite(Buffer.concat(chunks).toString("utf8"));
    if (out === null) {
      sendJson(res, 404, { error: "Not found" });
      return;
    }
    res.writeHead(reply.statusCode ?? 502, {
      ...headers,
      "content-length": Buffer.byteLength(out)
    });
    res.end(out);
  });
}

/**
 * Relays one request. `body` is an action body the proxy already read (it is sent as
 * read and audited when it answers an ask); without it the request streams through.
 * `rewrite` changes the reply before it leaves.
 */
export function forwardHttp(
  leg: ProxyLeg,
  req: IncomingMessage,
  res: ServerResponse,
  identity: IpcClientIdentity,
  body?: string,
  rewrite?: (text: string) => string | null
): void {
  const headers = upstreamHeaders(req.headers, leg.lease.token);
  if (body !== undefined) headers["content-length"] = Buffer.byteLength(body);
  const upstream = http.request(
    { host: "127.0.0.1", port: leg.lease.port, method: req.method, path: leg.upstream, headers },
    (reply) => {
      const {
        connection: _c,
        "keep-alive": _k,
        "transfer-encoding": _t,
        ...replyHeaders
      } = reply.headers;
      if (rewrite) {
        relayRewritten(reply, res, replyHeaders, rewrite);
        return;
      }
      res.writeHead(reply.statusCode ?? 502, replyHeaders);
      reply.pipe(res);
    }
  );
  upstream.on("error", () =>
    sendJson(res, 503, { error: "runtime_not_running", projectId: leg.lease.projectId })
  );
  res.on("close", () => upstream.destroy());
  if (body === undefined) {
    req.pipe(upstream);
    return;
  }
  upstream.end(body);
  auditApproval(leg, req, identity, body);
}

/** A close code a socket may send (1005/1006/1015 are reserved for the stack). */
function sendableCloseCode(code: number): number {
  return (code >= 1000 && code <= 1003) ||
    (code >= 1007 && code <= 1014) ||
    (code >= 3000 && code <= 4999)
    ? code
    : 1011;
}

/**
 * A phone that reads slower than the listener writes would pile the listener's
 * frames into this relay's send buffer without bound. Past the state-frame
 * high-water mark the listener's socket is paused instead, so its own
 * backpressure (`StateFrameBackpressure`) sees the congestion and skips state
 * frames until the phone drains; a phone stuck that long is dropped.
 */
function holdUpstreamWhileCongested(phone: WebSocket, upstream: WebSocket): void {
  if (upstream.isPaused || phone.bufferedAmount <= STATE_FRAME_HIGH_WATER_BYTES) return;
  upstream.pause();
  const since = Date.now();
  const poll = setInterval(() => {
    if (phone.readyState !== WebSocket.OPEN || upstream.readyState !== WebSocket.OPEN) {
      clearInterval(poll);
    } else if (Date.now() - since > STATE_FRAME_STUCK_EVICT_MS) {
      clearInterval(poll);
      phone.terminate();
    } else if (phone.bufferedAmount <= STATE_FRAME_RESYNC_LOW_WATER_BYTES) {
      clearInterval(poll);
      upstream.resume();
    }
  }, STATE_FRAME_RESYNC_POLL_MS);
  poll.unref();
}

/**
 * Bridges the phone's socket to the listener's. Frames the phone sent while the leg was
 * resolved are passed on in order once the listener's socket is open.
 */
export function bridgeSocket(
  leg: ProxyLeg,
  phone: WebSocket,
  req: IncomingMessage,
  identity: IpcClientIdentity,
  queued: Array<{ data: RawData; isBinary: boolean }>
): void {
  // A phone that left while its runtime was looked up gets no upstream: its close is already over.
  if (phone.readyState !== WebSocket.OPEN) return;
  const remote = req.socket?.remoteAddress ?? "unknown";
  const device = identity.kind === "device" ? identity.name : undefined;
  const upstream = new WebSocket(`ws://127.0.0.1:${leg.lease.port}/`, {
    headers: upstreamHeaders(req.headers, leg.lease.token) as Record<string, string>
  });
  const connectedAt = Date.now();
  const relay = (to: WebSocket) => (data: RawData, isBinary: boolean) => {
    if (!leg.allowed()) {
      phone.close(4403, "code_chats_disabled");
      upstream.close();
      return;
    }
    if (to.readyState !== WebSocket.OPEN) return;
    const screen = to === phone ? leg.frameScreen?.() : undefined;
    if (!screen) {
      to.send(data, { binary: isBinary });
      return;
    }
    const frame = screen(frameText(data));
    if (frame !== null) to.send(frame);
  };
  upstream.on("open", () => {
    leg.audit?.({
      type: "ws_connect",
      remote,
      at: connectedAt,
      detail: leg.label,
      ...(device ? { device } : {})
    });
    phone.removeAllListeners("message");
    phone.on("message", relay(upstream));
    for (const { data, isBinary } of queued.splice(0)) relay(upstream)(data, isBinary);
  });
  upstream.on("message", (data, isBinary) => {
    relay(phone)(data, isBinary);
    holdUpstreamWhileCongested(phone, upstream);
  });
  upstream.on("close", (code) => {
    if (phone.readyState === WebSocket.OPEN) phone.close(sendableCloseCode(code), "runtime_closed");
  });
  upstream.on("error", () => {
    if (phone.readyState === WebSocket.OPEN) phone.close(4503, "runtime_not_running");
  });
  phone.on("close", () => {
    upstream.close();
    leg.audit?.({
      type: "ws_disconnect",
      remote,
      at: Date.now(),
      detail: `${leg.label} ${Math.round((Date.now() - connectedAt) / 1000)}s`,
      ...(device ? { device } : {})
    });
  });
  phone.on("error", () => upstream.terminate());
}
