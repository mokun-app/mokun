import type { IncomingMessage, ServerResponse } from "node:http";
import type { WebSocket } from "ws";

import type { IpcClientIdentity } from "./companion-access.js";

/** What the server still does for a request its extension took. */
export interface IpcRouteServer {
  /** Runs an action body the extension already read on this server, and answers it. */
  answerAction(body: string): Promise<void>;
}

/**
 * A slice of a listener's routes owned by its host: the phone runtime's proxy to
 * the runtimes that host its conversations. The server authenticates the client
 * first (token, lockout, identity) and asks the extension before its own routes;
 * a `true` answer means the extension owns the response or socket.
 */
export interface IpcRouteExtension {
  http(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
    identity: IpcClientIdentity,
    server: IpcRouteServer
  ): Promise<boolean>;
  websocket(ws: WebSocket, req: IncomingMessage, identity: IpcClientIdentity): boolean;
}
