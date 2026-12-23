/**
 * IPC Server for Mokun Swift GUI
 * Provides HTTP + WebSocket interface for the Swift frontend to communicate with the runtime
 */

import { anySessionBusy } from "../agent/session-activity.js";
import { liveSessionActivity } from "./state-snapshot.js";
import { networkInterfaces } from "node:os";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createServer as createTlsServer } from "node:https";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { WebSocketServer } from "ws";
import type { WebSocket } from "ws";
import { createIpcActionRouter, type IpcActionRouter } from "./action-router.js";
import {
  isSoundtrackPath,
  serveArtifactExport,
  serveArtifactSoundtrack
} from "./artifact-export-route.js";
import { artifactDepsFor, handleGetArtifact } from "./artifact-http.js";
import { speechModelCatalog } from "../speech/speech-model-files.js";
import { speechTermsAccepted } from "../speech/speech-terms.js";
import { serveSpeechModelFile, serveSpeechModelManifest } from "./speech-model-route.js";
import { receiveDictation, receiveTalkAudio, serveSpeechStream } from "./speech-route.js";
import { DIAGNOSTICS_EXPORT_PATH, serveDiagnosticsExport } from "./diagnostics-route.js";
import { BROWSER_PANE_FRAME_PATH, serveBrowserPaneFrame } from "./browser-pane-frame-route.js";
import { answerIpcActionBody, handleIpcActionRequest, type IpcActionExecutor } from "./ipc-http.js";
import {
  answerJson,
  firstQueryValues,
  guardRequestListener,
  parseRequestUrl,
  WS_MAX_PAYLOAD_BYTES
} from "./ipc-crash-boundary.js";
import { HOST_TIME_ZONE_HEADER, noteHostTimeZone } from "../agent/agent-runs/host-time-zone.js";
import { resolveDisplayLocale, UI_LOCALE_HEADER } from "../agent/presentation/display-locale.js";
import { localizeActionResult } from "./localized-state.js";
import { assertIpcMethodAuthorized, type IpcClientAuthTier } from "./method-risk-map.js";
import { IpcRequestError } from "./ipc-request-error.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";
import type { IpcRouteExtension } from "./route-extension.js";
import { IpcStateBroadcaster } from "./state-broadcaster.js";
import { STATE_REV_HEADER } from "./state-patch.js";
import { WsHeartbeat } from "./ws-heartbeat.js";
import { DeviceSockets, handleWsConnection } from "./ws-handler.js";
import { IpcAuthThrottle, isLoopbackPeer } from "./ipc-auth-throttle.js";
import {
  approvalAuditDetail,
  COMPANION_APPROVAL_METHODS,
  COMPANION_REVOKE_SELF_METHOD,
  COMPANION_PAIR_PATH,
  handleCompanionAdminRoute,
  COMPANION_HEADERS_TIMEOUT_MS,
  COMPANION_REQUEST_TIMEOUT_MS,
  handlePairRequest,
  type CompanionAccess,
  type IpcClientIdentity
} from "./companion-access.js";
import { ListenerHostNames, listenerAddresses, listenerEndpoints } from "./companion-endpoints.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";

export type { IpcServerDeps } from "./ipc-server-deps.js";

/** Version of the Swift↔runtime IPC contract; bump on breaking changes. */
export const IPC_PROTOCOL_VERSION = 1;

export interface IpcServerOptions {
  /** Bind address. Anything beyond the localhost default is opt-in (companion
   *  mode) — the caller owns the warning copy and the threat-model stance. */
  bindHost?: string;
  /** Externally supplied stable token (companion mode). When omitted a fresh
   *  per-start `randomUUID()` is used, matching the Mac GUI ready-line flow. */
  authToken?: string;
  /** Connection audit hook (companion mode): client connects/disconnects and
   *  auth failures/lockouts. The caller owns persistence; errors are ignored. */
  onAuditEvent?: (event: IpcAuditEvent) => void;
  /** Restrict high-risk IPC methods (companion / remote clients). */
  clientAuthTier?: "local" | "companion";
  /** Companion mode: serve TLS with the pinned certificate and authenticate
   *  phones by per-device token. `authToken` then belongs to the Mac app alone
   *  and is accepted from this machine only. */
  companionAccess?: CompanionAccess;
  /** Routes the host owns on this listener (the phone runtime's proxy); asked first. */
  routeExtension?: IpcRouteExtension;
}

export interface IpcAuditEvent {
  type: "ws_connect" | "ws_disconnect" | "auth_fail" | "lockout" | "approval";
  /** Remote address as reported by the socket. */
  remote: string;
  /** Unix ms timestamp. */
  at: number;
  detail?: string;
  /** Name of the paired phone behind the event, when there is one. */
  device?: string;
}

export class IpcServer {
  private server: ReturnType<typeof createServer> | null = null;
  private readonly companionAccess: CompanionAccess | undefined;
  private readonly routeExtension: IpcRouteExtension | undefined;
  private readonly deviceSockets = new DeviceSockets();
  private wss: WebSocketServer | null = null;
  private readonly actionRouter: IpcActionRouter;
  private readonly broadcaster: IpcStateBroadcaster;
  private readonly heartbeat = new WsHeartbeat();
  /** Shared secret. The Swift app receives it via the ready-line JSON and must
   *  include it as `X-Mokun-Token` on every request; companion clients get a
   *  stable token injected via {@link IpcServerOptions.authToken}. */
  private readonly authToken: string;
  private readonly bindHost: string;
  private readonly authThrottle: IpcAuthThrottle;
  private readonly listenerHostNames = new ListenerHostNames();
  private readonly clientAuthTier: IpcClientAuthTier;
  private readonly onAuditEvent: ((event: IpcAuditEvent) => void) | undefined;

  constructor(
    private deps: IpcServerDeps,
    private port: number = 0,
    options: IpcServerOptions = {}
  ) {
    this.authToken = options.authToken ?? randomUUID();
    this.bindHost = options.bindHost ?? "127.0.0.1";
    this.onAuditEvent = options.onAuditEvent;
    this.companionAccess = options.companionAccess;
    this.routeExtension = options.routeExtension;
    this.authThrottle = new IpcAuthThrottle({
      onFailure: (remote) => this.emitAudit("auth_fail", remote),
      onLockout: (remote, failures) => {
        console.error(`[ipc-server] auth lockout for ${remote} (${failures} failures)`);
        this.emitAudit("lockout", remote, `${failures} failures`);
      }
    });
    this.clientAuthTier = options.clientAuthTier ?? "local";
    this.broadcaster = new IpcStateBroadcaster(deps, this.clientAuthTier);
    this.actionRouter = createIpcActionRouter({
      deps,
      clientAuthTier: options.clientAuthTier ?? "local",
      broadcastState: () => this.broadcaster.broadcastState(),
      broadcastSessionListUpdated: () => this.broadcaster.broadcastSessionListUpdated(),
      resolveMemoryWorkspaceHash: (value) => this.resolveMemoryWorkspaceHash(value)
    });
  }

  /** Returns the auth token so the caller can embed it in the ready-line. */
  getAuthToken(): string {
    return this.authToken;
  }

  /** Constant-time token check. Both sides are hashed first so neither length
   *  nor prefix of the secret leaks through comparison timing. */
  private tokenMatches(candidate: unknown): boolean {
    if (typeof candidate !== "string") return false;
    const a = createHash("sha256").update(candidate).digest();
    const b = createHash("sha256").update(this.authToken).digest();
    return timingSafeEqual(a, b);
  }

  /** Who a presented token belongs to; null when it opens nothing. */
  private identify(candidate: unknown, remote: string): IpcClientIdentity | null {
    if (typeof candidate !== "string") return null;
    if (!this.companionAccess) return this.tokenMatches(candidate) ? { kind: "shared" } : null;
    const device = this.companionAccess.authenticate(candidate);
    if (device) return { kind: "device", ...device };
    return this.tokenMatches(candidate) && isLoopbackPeer(remote) ? { kind: "admin" } : null;
  }

  private emitAudit(
    type: IpcAuditEvent["type"],
    remote: string,
    detail?: string,
    device?: string
  ): void {
    try {
      this.onAuditEvent?.({
        type,
        remote,
        at: Date.now(),
        ...(detail ? { detail } : {}),
        ...(device ? { device } : {})
      });
    } catch (error) {
      // audit must never break serving
      noteSuppressedError("ipc-server.emitAudit", error);
    }
  }

  private resolveMemoryWorkspaceHash(value?: string): string {
    if (value && value !== this.deps.workspaceRoot) return value;
    return this.deps.workspaceHash ?? this.deps.workspaceRoot;
  }

  /** Resolves with the bound port; rejects when the listener cannot bind (e.g. `EADDRINUSE`). */
  start(): Promise<number> {
    return new Promise((resolve, reject) => {
      if (this.server) {
        resolve(this.port);
        return;
      }
      this._startInternal(resolve, reject);
    });
  }

  private _startInternal(
    onListening: (port: number) => void,
    onFailed: (error: Error) => void
  ): void {
    const listener = guardRequestListener((req, res) => this.handleRequest(req, res));
    const server = this.companionAccess
      ? createTlsServer({ ...this.companionAccess.tls, minVersion: "TLSv1.2" }, listener)
      : createServer(listener);
    server.headersTimeout = COMPANION_HEADERS_TIMEOUT_MS;
    server.requestTimeout = COMPANION_REQUEST_TIMEOUT_MS;
    this.server = server;
    const wss = new WebSocketServer({ server, maxPayload: WS_MAX_PAYLOAD_BYTES });
    this.wss = wss;

    let listening = false;
    server.on("error", (error: Error) => {
      if (listening) {
        console.error(`[ipc-server] server error: ${unknownErrorMessage(error)}`);
        return;
      }
      this.stop();
      onFailed(error);
    });
    wss.on("error", (error: Error) => {
      noteSuppressedError("ipc-server.wss", error, "best-effort");
    });
    wss.on("connection", (ws: WebSocket, req: IncomingMessage) => {
      try {
        handleWsConnection(ws, req, {
          bindHost: this.bindHost,
          authThrottle: this.authThrottle,
          broadcaster: this.broadcaster,
          heartbeat: this.heartbeat,
          deviceSockets: this.deviceSockets,
          routeExtension: this.routeExtension,
          identify: (candidate, remote) => this.identify(candidate, remote),
          onClientConnected: () => this.deps.onClientConnected?.(),
          emitAudit: (type, remote, detail, device) => this.emitAudit(type, remote, detail, device)
        });
      } catch (error) {
        // A throw here would reach uncaughtException and shut the runtime down.
        noteSuppressedError("ipc-server.handleConnection", error, "best-effort");
        this.broadcaster.removeClient(ws);
        try {
          ws.close(1011, "Internal error");
        } catch (closeError) {
          noteSuppressedError("ipc-server.handleConnection.close", closeError, "best-effort");
        }
      }
    });

    this.broadcaster.start();
    this.heartbeat.start();

    server.listen(this.port, this.bindHost, () => {
      listening = true;
      const addr = server.address();
      const actual = addr && typeof addr === "object" ? addr.port : this.port;
      this.port = actual;
      console.error(`Mokun IPC server listening on ${this.bindHost}:${actual}`);
      onListening(actual);
    });
  }

  private handleRequest(req: IncomingMessage, res: ServerResponse): void | Promise<void> {
    // CORS: omit Allow-Origin — deny cross-origin browser access by omission.
    res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type, X-Mokun-Token, X-Mokun-Ui-Locale, X-Mokun-Time-Zone"
    );

    if (req.method === "OPTIONS") {
      res.writeHead(200);
      res.end();
      return;
    }

    if (this.companionAccess && req.method === "POST" && req.url === COMPANION_PAIR_PATH) {
      return handlePairRequest(this.companionAccess, this.authThrottle, req, res);
    }

    // Validate the token on every other non-OPTIONS request.
    const remote = req.socket?.remoteAddress ?? "unknown";
    const identity = this.identify(req.headers["x-mokun-token"], remote);
    const verdict = this.authThrottle.check(remote, identity !== null);
    if (verdict === "locked_out") {
      answerJson(res, 429, { error: "Too many failed auth attempts" });
      return;
    }
    if (verdict === "unauthorized") {
      answerJson(res, 401, { error: "Unauthorized" });
      return;
    }

    // A companion is another machine: only this host's own clients report its zone.
    if (identity?.kind !== "device") noteHostTimeZone(req.headers[HOST_TIME_ZONE_HEADER]);
    const url = parseRequestUrl(req.url);
    if (!url) {
      answerJson(res, 400, { error: "Bad request URL" });
      return;
    }
    return this.route(req, res, url, identity ?? { kind: "shared" });
  }

  /** The last known origins; looks the addresses' names up again for the next caller. */
  private listenerEndpoints(): string[] {
    const listener = { bindHost: this.bindHost, port: this.port, interfaces: networkInterfaces() };
    void this.listenerHostNames.refresh(listenerAddresses(listener));
    return listenerEndpoints({ ...listener, names: this.listenerHostNames.current });
  }

  /** The origins with the addresses' names looked up first: what a pairing link carries. */
  private async freshListenerEndpoints(): Promise<string[]> {
    const listener = { bindHost: this.bindHost, port: this.port, interfaces: networkInterfaces() };
    await this.listenerHostNames.refresh(listenerAddresses(listener));
    return listenerEndpoints({ ...listener, names: this.listenerHostNames.current });
  }

  private async route(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
    identity: IpcClientIdentity
  ): Promise<void> {
    const pathname = url.pathname;
    const query = firstQueryValues(url);
    if (this.companionAccess) {
      const handled = await handleCompanionAdminRoute(this.companionAccess, {
        req,
        res,
        pathname,
        identity,
        onRevoked: (deviceId) => this.deviceSockets.disconnect(deviceId),
        endpoints: () => this.freshListenerEndpoints()
      });
      if (handled) return;
    }
    if (
      this.routeExtension &&
      (await this.routeExtension.http(req, res, url, identity, {
        answerAction: (body) => answerIpcActionBody(res, body, this.actionExecutor(req, identity))
      }))
    ) {
      return;
    }
    if (pathname === "/health" && req.method === "GET") {
      // Authenticated liveness + build/protocol handshake: a booting
      // peer pings this before deciding to yield to a live incumbent.
      answerJson(res, 200, {
        ok: true,
        pid: process.pid,
        buildHash: this.deps.buildHash ?? null,
        protocolVersion: IPC_PROTOCOL_VERSION,
        host: process.platform === "darwin" ? "mac" : "pc",
        ...(identity.kind === "device" ? { endpoints: this.listenerEndpoints() } : {})
      });
    } else if (pathname === "/api/state" && req.method === "GET") {
      this.handleGetState(req, res);
    } else if (pathname === "/api/activity" && req.method === "GET") {
      const downloads = this.deps.localLibrary?.status()?.downloads ?? [];
      answerJson(res, 200, {
        busy: anySessionBusy(liveSessionActivity(this.deps)),
        downloading: downloads.some(({ phase }) => phase === "running")
      });
    } else if (pathname === "/api/action" && req.method === "POST") {
      return this.handleAction(req, res, identity);
    } else if (pathname === "/api/models" && req.method === "GET") {
      this.handleGetModels(res);
    } else if (pathname.startsWith("/api/artifacts/") && req.method === "GET") {
      if (query.export !== undefined)
        return serveArtifactExport(
          artifactDepsFor(this.deps, this.clientAuthTier),
          pathname,
          query,
          res
        );
      if (isSoundtrackPath(pathname)) {
        return serveArtifactSoundtrack(
          artifactDepsFor(this.deps, this.clientAuthTier),
          pathname,
          req.headers.range,
          res
        );
      }
      handleGetArtifact(
        this.deps,
        artifactDepsFor(this.deps, this.clientAuthTier),
        pathname,
        query,
        res
      );
    } else if (pathname === "/api/speech/models" && req.method === "GET") {
      return serveSpeechModelManifest(speechModelCatalog(), res);
    } else if (pathname.startsWith("/api/speech/models/") && req.method === "GET") {
      return serveSpeechModelFile(speechModelCatalog(), pathname, req.headers.range, res);
    } else if (pathname.startsWith("/api/speech/stream/") && req.method === "GET") {
      serveSpeechStream(this.deps.speech, pathname, res);
    } else if (pathname === "/api/speech/dictate" && req.method === "POST") {
      const tier = identity.kind === "device" ? "companion" : this.clientAuthTier;
      const settings = this.deps.getSettings?.({ scope: "global" }) ?? {};
      return receiveDictation(this.deps.speech, tier, speechTermsAccepted(settings), req, res);
    } else if (pathname.startsWith("/api/speech/talk/") && req.method === "POST") {
      const tier = identity.kind === "device" ? "companion" : this.clientAuthTier;
      return receiveTalkAudio(this.deps.speech, tier, req, res, pathname);
    } else if (pathname === DIAGNOSTICS_EXPORT_PATH && req.method === "GET") {
      return serveDiagnosticsExport(this.deps, identity.kind === "device", res);
    } else if (pathname === BROWSER_PANE_FRAME_PATH && req.method === "GET") {
      return serveBrowserPaneFrame(this.deps, query, res);
    } else {
      answerJson(res, 404, { error: "Not found" });
    }
  }

  stop(): void {
    this.heartbeat.stop();
    this.broadcaster.stop();
    this.wss?.close();
    this.server?.close();
    this.server = null;
    this.wss = null;
  }

  /** Notify Swift clients of a runtime error so the UI can display it. */
  broadcastError(category: string, message: string): void {
    this.broadcaster.broadcastError(category, message);
  }

  /** Tell clients the session list changed (e.g. another process wrote to the
   *  shared store) so they refresh — used by the cross-process session watch. */
  broadcastSessionListUpdated(): void {
    this.broadcaster.broadcastSessionListUpdated();
  }

  /** The host focused another conversation (`deps.store` now resolves to its store). */
  refocusSession(): void {
    this.broadcaster.rebindStore();
  }

  /** Re-broadcast the full state snapshot (e.g. after reloading the active
   *  session from disk when another process updated it). */
  broadcastState(): void {
    this.broadcaster.broadcastState();
  }

  /** A change that may fire in bursts (progress ticks): ships on the 50 ms coalescer, not at once. */
  scheduleStateBroadcast(): void {
    this.broadcaster.scheduleBroadcast();
  }

  private handleGetState(req: IncomingMessage, res: ServerResponse): void {
    const locale = resolveDisplayLocale(req.headers?.[UI_LOCALE_HEADER]);
    // A pending change ships first, so the revision names exactly the baseline this snapshot is.
    this.broadcaster.flushPending();
    const rev = this.broadcaster.currentRevision(locale);
    if (rev !== null) res.setHeader(STATE_REV_HEADER, String(rev));
    answerJson(res, 200, this.broadcaster.getStateSnapshot(locale));
  }

  private async handleAction(
    req: IncomingMessage,
    res: ServerResponse,
    identity: IpcClientIdentity
  ): Promise<void> {
    await handleIpcActionRequest(req, res, this.actionExecutor(req, identity));
  }

  /** Runs one action for this client: localized answer, audited approval. */
  private actionExecutor(req: IncomingMessage, identity: IpcClientIdentity): IpcActionExecutor {
    const locale = resolveDisplayLocale(req.headers?.[UI_LOCALE_HEADER]);
    return async (method, params, sessionId, signal) => {
      if (method === COMPANION_REVOKE_SELF_METHOD)
        return this.revokeOwnDevice(req, identity, params);
      const result = localizeActionResult(
        method,
        await this.actionRouter.execute(method, params, sessionId, signal),
        locale
      );
      if (identity.kind === "device" && COMPANION_APPROVAL_METHODS.has(method)) {
        const remote = req.socket?.remoteAddress ?? "unknown";
        this.emitAudit("approval", remote, approvalAuditDetail(method, params), identity.name);
      }
      return result;
    };
  }

  /**
   * The device behind this request's token leaves. The id comes from the identity the token
   * resolved to; the body is never read for one. Same cut-off as the Mac's revoke; the audit
   * shows the phone leaving, which the clients already render.
   */
  private revokeOwnDevice(
    req: IncomingMessage,
    identity: IpcClientIdentity,
    params: unknown
  ): { revoked: boolean } {
    assertIpcMethodAuthorized(
      COMPANION_REVOKE_SELF_METHOD,
      this.clientAuthTier,
      params,
      this.deps.companionSurface
    );
    if (identity.kind !== "device" || !this.companionAccess) {
      throw new IpcRequestError(403, "Only a paired phone can remove itself");
    }
    const revoked = this.companionAccess.revokeDevice(identity.id);
    if (revoked) {
      this.deviceSockets.disconnect(identity.id);
      this.emitAudit(
        "ws_disconnect",
        req.socket?.remoteAddress ?? "unknown",
        "signed out",
        identity.name
      );
    }
    return { revoked };
  }

  private handleGetModels(res: ServerResponse): void {
    answerJson(res, 200, { models: this.deps.getAvailableModels() });
  }
}
