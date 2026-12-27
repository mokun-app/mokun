/**
 * IPC Server for Mokun Swift GUI
 * Provides HTTP + WebSocket interface for the Swift frontend to communicate with the runtime
 */

import { anySessionBusy } from "../agent/session/session-activity.js";
import { liveSessionActivity } from "./state-snapshot.js";
import { networkInterfaces } from "node:os";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createServer as createTlsServer } from "node:https";
import { randomUUID } from "node:crypto";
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
  WS_MAX_PAYLOAD_BYTES
} from "./ipc-crash-boundary.js";
import { resolveDisplayLocale, UI_LOCALE_HEADER } from "../utils/display-locale.js";
import type { IpcClientAuthTier } from "./method-risk-map.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";
import { admitIpcRequest } from "./ipc-request-admission.js";
import type { IpcRouteExtension } from "./route-extension.js";
import { IpcStateBroadcaster } from "./state-broadcaster.js";
import { STATE_REV_HEADER } from "./state-patch.js";
import { WsHeartbeat } from "./ws-heartbeat.js";
import { acceptWsConnection, DeviceSockets } from "./ws-handler.js";
import { createClientActionExecutor } from "./client-action-executor.js";
import { identifyIpcClient } from "./ipc-client-identity.js";
import type { IpcAuditEvent, IpcServerOptions } from "./ipc-server-options.js";
import { IpcAuthThrottle } from "./ipc-auth-throttle.js";
import {
  handleCompanionAdminRoute,
  COMPANION_HEADERS_TIMEOUT_MS,
  COMPANION_REQUEST_TIMEOUT_MS,
  type CompanionAccess,
  type IpcClientIdentity
} from "./companion-access.js";
import { ListenerHostNames, listenerAddresses, listenerEndpoints } from "./companion-endpoints.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";

export type { IpcServerDeps } from "./ipc-server-deps.js";

/** Version of the Swift↔runtime IPC contract; bump on breaking changes. */
export const IPC_PROTOCOL_VERSION = 1;

export type { IpcServerOptions, IpcAuditEvent } from "./ipc-server-options.js";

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

  private identify(candidate: unknown, remote: string): IpcClientIdentity | null {
    return identifyIpcClient(candidate, remote, this.authToken, this.companionAccess);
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
      acceptWsConnection(ws, req, {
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
    const gate = admitIpcRequest(
      {
        companionAccess: this.companionAccess,
        authThrottle: this.authThrottle,
        identify: (candidate, remote) => this.identify(candidate, remote)
      },
      req,
      res
    );
    if (!gate.admitted) return gate.answered;
    return this.route(req, res, gate.url, gate.identity);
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
    // What a route gives a caller: a paired phone is a companion on any listener, and every
    // caller is one on the loopback listener the phone proxy forwards to.
    const tier = identity.kind === "device" ? "companion" : this.clientAuthTier;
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
      this.answerHealth(res, identity);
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
        return serveArtifactExport(artifactDepsFor(this.deps, tier), pathname, query, res, req);
      if (isSoundtrackPath(pathname)) {
        return serveArtifactSoundtrack(
          artifactDepsFor(this.deps, tier),
          pathname,
          req.headers.range,
          res
        );
      }
      handleGetArtifact(this.deps, artifactDepsFor(this.deps, tier), pathname, query, res);
    } else if (pathname === "/api/speech/models" && req.method === "GET") {
      return serveSpeechModelManifest(speechModelCatalog(), res);
    } else if (pathname.startsWith("/api/speech/models/") && req.method === "GET") {
      return serveSpeechModelFile(speechModelCatalog(), pathname, req.headers.range, res);
    } else if (pathname.startsWith("/api/speech/stream/") && req.method === "GET") {
      serveSpeechStream(this.deps.speech, pathname, res);
    } else if (pathname === "/api/speech/dictate" && req.method === "POST") {
      const settings = this.deps.getSettings?.({ scope: "global" }) ?? {};
      return receiveDictation(this.deps.speech, tier, speechTermsAccepted(settings), req, res);
    } else if (pathname.startsWith("/api/speech/talk/") && req.method === "POST") {
      return receiveTalkAudio(this.deps.speech, tier, req, res, pathname);
    } else if (pathname === DIAGNOSTICS_EXPORT_PATH && req.method === "GET") {
      return serveDiagnosticsExport(this.deps, tier === "companion", res);
    } else if (pathname === BROWSER_PANE_FRAME_PATH && req.method === "GET") {
      return serveBrowserPaneFrame(this.deps, query, res);
    } else {
      answerJson(res, 404, { error: "Not found" });
    }
  }

  /** Authenticated liveness + build/protocol handshake: a booting peer pings this before
   *  deciding to yield to a live incumbent. */
  private answerHealth(res: ServerResponse, identity: IpcClientIdentity): void {
    answerJson(res, 200, {
      ok: true,
      pid: process.pid,
      buildHash: this.deps.buildHash ?? null,
      protocolVersion: IPC_PROTOCOL_VERSION,
      host: process.platform === "darwin" ? "mac" : "pc",
      ...(identity.kind === "device" ? { endpoints: this.listenerEndpoints() } : {})
    });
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

  private actionExecutor(req: IncomingMessage, identity: IpcClientIdentity): IpcActionExecutor {
    return createClientActionExecutor(
      {
        deps: this.deps,
        actionRouter: this.actionRouter,
        clientAuthTier: this.clientAuthTier,
        companionAccess: this.companionAccess,
        deviceSockets: this.deviceSockets,
        emitAudit: (type, remote, detail, device) => this.emitAudit(type, remote, detail, device)
      },
      req,
      identity
    );
  }

  private handleGetModels(res: ServerResponse): void {
    answerJson(res, 200, { models: this.deps.getAvailableModels() });
  }
}
