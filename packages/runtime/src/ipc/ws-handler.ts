import type { IncomingMessage } from "node:http";
import type { WebSocket } from "ws";
import { HOST_TIME_ZONE_HEADER, noteHostTimeZone } from "../agent/agent-runs/host-time-zone.js";
import { resolveDisplayLocale, UI_LOCALE_HEADER } from "../utils/display-locale.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";
import type { IpcClientIdentity } from "./companion-access.js";
import { guardWebSocket, isAllowedWsOrigin, parseRequestUrl } from "./ipc-crash-boundary.js";
import type { IpcAuthThrottle } from "./ipc-auth-throttle.js";
import type { IpcRouteExtension } from "./route-extension.js";
import type { IpcStateBroadcaster } from "./state-broadcaster.js";
import type { WsHeartbeat } from "./ws-heartbeat.js";

/** Every phone's open sockets, so a revoke cuts them at once. */
export class DeviceSockets {
  private readonly sockets = new Map<string, Set<WebSocket>>();

  track(deviceId: string, ws: WebSocket): void {
    const set = this.sockets.get(deviceId) ?? new Set<WebSocket>();
    set.add(ws);
    this.sockets.set(deviceId, set);
    ws.on("close", () => this.sockets.get(deviceId)?.delete(ws));
  }

  /** A revoked phone is cut off at once, not at its next reconnect. */
  disconnect(deviceId: string): void {
    for (const ws of this.sockets.get(deviceId) ?? []) {
      ws.close(4401, "Revoked");
    }
    this.sockets.delete(deviceId);
  }
}

/** The view an accepted socket follows. */
export interface WsView {
  broadcaster: IpcStateBroadcaster;
  onClientConnected: (() => void) | undefined;
  release(): void;
}

export interface WsConnectionParts {
  bindHost: string;
  authThrottle: IpcAuthThrottle;
  /** `null`: the request names no valid view. */
  openView(req: IncomingMessage, identity: IpcClientIdentity): WsView | null;
  heartbeat: WsHeartbeat;
  deviceSockets: DeviceSockets;
  routeExtension: IpcRouteExtension | undefined;
  identify(candidate: unknown, remote: string): IpcClientIdentity | null;
  emitAudit(
    type: "ws_connect" | "ws_disconnect",
    remote: string,
    detail?: string,
    device?: string
  ): void;
}

/** `handleWsConnection` behind a catch: a socket that fails to wire is closed, never fatal. */
export function acceptWsConnection(
  ws: WebSocket,
  req: IncomingMessage,
  parts: WsConnectionParts
): void {
  try {
    handleWsConnection(ws, req, parts);
  } catch (error) {
    // A throw here would reach uncaughtException and shut the runtime down.
    // The socket's close lets its view go.
    noteSuppressedError("ws-handler.handleConnection", error, "best-effort");
    try {
      ws.close(1011, "Internal error");
    } catch (closeError) {
      noteSuppressedError("ws-handler.handleConnection.close", closeError, "best-effort");
    }
  }
}

/** Authenticates one upgraded socket and wires it to the state broadcaster. */
function handleWsConnection(ws: WebSocket, req: IncomingMessage, parts: WsConnectionParts): void {
  guardWebSocket(ws);
  const allowQueryToken =
    (process.env.MOKUN_WS_QUERY_TOKEN ?? "").trim().toLowerCase() === "1" ||
    (process.env.MOKUN_WS_QUERY_TOKEN ?? "").trim().toLowerCase() === "true";
  // The query-token opt-in exists for a browser client served from another
  // origin (the SPA's dev server), so it admits that Origin too; the token
  // check below still applies.
  if (!allowQueryToken && !isAllowedWsOrigin(req, [parts.bindHost])) {
    ws.close(4403, "Forbidden origin");
    return;
  }
  // Token from the `X-Mokun-Token` upgrade header. A URL carries further than
  // a header (proxy and server logs, crash reports), so `?token=` is read only
  // under the `MOKUN_WS_QUERY_TOKEN` opt-in a browser client needs.
  const remote = req.socket?.remoteAddress ?? "unknown";
  const headerToken = req.headers?.["x-mokun-token"];
  const queryToken = allowQueryToken
    ? (parseRequestUrl(req.url)?.searchParams.get("token") ?? undefined)
    : undefined;
  const identity = parts.identify(headerToken ?? queryToken, remote);
  const verdict = parts.authThrottle.check(remote, identity !== null);
  if (verdict === "locked_out") {
    ws.close(4429, "Too many failed auth attempts");
    return;
  }
  if (verdict === "unauthorized" || !identity) {
    ws.close(4401, "Unauthorized");
    return;
  }
  const view = parts.openView(req, identity);
  if (!view) {
    ws.close(4400, "Invalid view");
    return;
  }
  ws.on("close", () => {
    view.broadcaster.removeClient(ws);
    view.release();
  });
  view.onClientConnected?.();
  if (identity.kind !== "device") noteHostTimeZone(req.headers?.[HOST_TIME_ZONE_HEADER]);
  parts.heartbeat.attach(ws);
  // Tracked before an extension takes the socket, so a revoke cuts a proxied one too.
  const device = identity.kind === "device" ? identity : null;
  if (device) parts.deviceSockets.track(device.id, ws);
  if (parts.routeExtension?.websocket(ws, req, identity)) return;
  view.broadcaster.addClient(ws, resolveDisplayLocale(req.headers?.[UI_LOCALE_HEADER]));
  const connectedAt = Date.now();
  parts.emitAudit("ws_connect", remote, undefined, device?.name);

  ws.on("close", () => {
    const seconds = Math.round((Date.now() - connectedAt) / 1000);
    parts.emitAudit("ws_disconnect", remote, `${seconds}s`, device?.name);
  });

  ws.on("message", (data: Buffer) => {
    handleWsMessage(ws, data.toString(), view.broadcaster);
  });
}

function handleWsMessage(ws: WebSocket, data: string, broadcaster: IpcStateBroadcaster): void {
  try {
    const message: unknown = JSON.parse(data);
    if (!isRecord(message)) return;
    if (message.type === "ping") ws.send(JSON.stringify({ type: "pong" }));
    else if (message.type === "resync") broadcaster.resync(ws);
  } catch (error) {
    // Ignore invalid messages
    noteSuppressedError("ws-handler.handleWsMessage", error, "probe");
  }
}
