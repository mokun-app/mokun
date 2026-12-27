/**
 * Views of one runtime on one listener. The DEFAULT view is the server's own deps,
 * broadcaster and action router; a local client that names a view in `x-mokun-view`
 * (WebSocket upgrade, `GET /api/state`, `POST /api/action`) gets one of its own: its own
 * shown conversation, state stream and `rev`. No header is the default view.
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import { resolveDisplayLocale, UI_LOCALE_HEADER } from "../utils/display-locale.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { createIpcActionRouter, type IpcActionRouter } from "./action-router.js";
import type { IpcClientIdentity } from "./companion-access.js";
import { answerJson } from "./ipc-crash-boundary.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";
import type { IpcClientAuthTier } from "./method-risk-map.js";
import { IpcStateBroadcaster } from "./state-broadcaster.js";
import { STATE_REV_HEADER } from "./state-patch.js";
import type { WsView } from "./ws-handler.js";

export const IPC_VIEW_HEADER = "x-mokun-view";

/**
 * A view id is the client's own opaque name (a UUID). It is NOT a security boundary: any
 * caller holding the runtime's token may name any view. It only says whose screen a call
 * belongs to.
 */
const VIEW_ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * How long a view outlives its last socket or request: a client reconnects, or connects
 * after its first call, without losing the chat it shows.
 * @provenance design
 */
export const IPC_VIEW_GRACE_MS = 60_000;

/**
 * Views without a socket or request kept at once; a client naming a new view per call
 * drops the oldest instead of piling them up.
 * @provenance cap
 */
export const MAX_IDLE_IPC_VIEWS = 16;

/** What the host builds for one view. */
export interface IpcViewHandle {
  deps: IpcServerDeps;
  /** The view shows another conversation (`deps.store` now resolves to its store). */
  onFocusChange(listener: () => void): () => void;
  /** A socket is attached to the view, or the last one left. */
  setConnected(connected: boolean): void;
  dispose(): void;
}

export interface IpcView {
  deps: IpcServerDeps;
  broadcaster: IpcStateBroadcaster;
  actionRouter: IpcActionRouter;
}

/** What a view's router shares with every other: the listener's tier and its broadcasts. */
export interface IpcViewServer {
  clientAuthTier: IpcClientAuthTier;
  broadcastState(): void;
  broadcastSessionListUpdated(): void;
}

export function createIpcView(deps: IpcServerDeps, server: IpcViewServer): IpcView {
  return {
    deps,
    broadcaster: new IpcStateBroadcaster(deps, server.clientAuthTier),
    actionRouter: createIpcActionRouter({
      deps,
      clientAuthTier: server.clientAuthTier,
      broadcastState: () => server.broadcastState(),
      broadcastSessionListUpdated: () => server.broadcastSessionListUpdated(),
      resolveMemoryWorkspaceHash: (value) =>
        value && value !== deps.workspaceRoot ? value : (deps.workspaceHash ?? deps.workspaceRoot)
    })
  };
}

/** `GET /api/state` in `view`. */
export function serveViewState(view: IpcView, req: IncomingMessage, res: ServerResponse): void {
  const locale = resolveDisplayLocale(req.headers?.[UI_LOCALE_HEADER]);
  // A pending change ships first, so the revision names exactly the baseline this snapshot is.
  view.broadcaster.flushPending();
  const rev = view.broadcaster.currentRevision(locale);
  if (rev !== null) res.setHeader(STATE_REV_HEADER, String(rev));
  answerJson(res, 200, view.broadcaster.getStateSnapshot(locale));
}

/** One use of a view: the request or socket that holds it, until `release`. */
interface IpcViewUse {
  view: IpcView;
  release(): void;
}

interface NamedView {
  view: IpcView;
  handle: IpcViewHandle;
  stopFocus: () => void;
  requests: number;
  sockets: number;
  expiry: ReturnType<typeof setTimeout> | null;
}

export class IpcViews {
  private readonly named = new Map<string, NamedView>();

  constructor(
    private readonly fallback: IpcView,
    private readonly server: IpcViewServer,
    private readonly open: ((viewId: string) => IpcViewHandle) | undefined
  ) {}

  /** Whether a view header is honoured on this listener at all. */
  get supported(): boolean {
    return this.open !== undefined && this.server.clientAuthTier === "local";
  }

  /**
   * The view a request belongs to; `null` for a view header that is no id — never the
   * default view, which is another screen. Phones and listeners without views ignore the
   * header.
   */
  private use(
    req: IncomingMessage,
    identity: IpcClientIdentity,
    kind: "request" | "socket"
  ): IpcViewUse | null {
    const name = req.headers?.[IPC_VIEW_HEADER];
    if (name === undefined || identity.kind === "device" || !this.supported) {
      return { view: this.fallback, release: () => {} };
    }
    if (typeof name !== "string" || !VIEW_ID.test(name)) return null;
    const entry = this.named.get(name) ?? this.create(name);
    this.count(entry, kind, 1);
    let held = true;
    return {
      view: entry.view,
      release: () => {
        if (!held) return;
        held = false;
        this.count(entry, kind, -1);
        if (entry.requests === 0 && entry.sockets === 0 && this.named.get(name) === entry) {
          this.expireLater(name, entry);
        }
      }
    };
  }

  /** Runs an HTTP route in the view its request names, held for as long as it takes. */
  async answer(
    req: IncomingMessage,
    res: ServerResponse,
    identity: IpcClientIdentity,
    route: (view: IpcView) => void | Promise<void>
  ): Promise<void> {
    const use = this.use(req, identity, "request");
    if (!use) return answerJson(res, 400, { error: "Invalid view id" });
    try {
      await route(use.view);
    } finally {
      use.release();
    }
  }

  /** The view an accepted socket follows; `null` for a header that is no id. */
  socket(req: IncomingMessage, identity: IpcClientIdentity): WsView | null {
    const use = this.use(req, identity, "socket");
    if (!use) return null;
    return {
      broadcaster: use.view.broadcaster,
      onClientConnected: () => use.view.deps.onClientConnected?.(),
      release: () => use.release()
    };
  }

  /** Every named view somebody is connected to: what a runtime-wide broadcast reaches. */
  connected(): IpcStateBroadcaster[] {
    return [...this.named.values()]
      .filter((entry) => entry.sockets > 0)
      .map((entry) => entry.view.broadcaster);
  }

  stop(): void {
    for (const [name, entry] of [...this.named]) this.close(name, entry);
  }

  private create(name: string): NamedView {
    this.evictIdle();
    const handle = this.open!(name);
    const view = createIpcView(handle.deps, this.server);
    const entry: NamedView = {
      view,
      handle,
      stopFocus: handle.onFocusChange(() => view.broadcaster.rebindStore()),
      requests: 0,
      sockets: 0,
      expiry: null
    };
    this.named.set(name, entry);
    return entry;
  }

  private count(entry: NamedView, kind: "request" | "socket", by: 1 | -1): void {
    if (entry.expiry) clearTimeout(entry.expiry);
    entry.expiry = null;
    if (kind === "request") {
      entry.requests += by;
      return;
    }
    entry.sockets += by;
    if (by === 1 && entry.sockets === 1) {
      entry.view.broadcaster.start();
      entry.handle.setConnected(true);
    } else if (by === -1 && entry.sockets === 0) {
      entry.handle.setConnected(false);
    }
  }

  private expireLater(name: string, entry: NamedView): void {
    entry.expiry = setTimeout(() => this.close(name, entry), IPC_VIEW_GRACE_MS);
    entry.expiry.unref?.();
  }

  private evictIdle(): void {
    const idle = [...this.named].filter(([, entry]) => entry.expiry !== null);
    for (const [name, entry] of idle.slice(0, idle.length - MAX_IDLE_IPC_VIEWS + 1)) {
      this.close(name, entry);
    }
  }

  private close(name: string, entry: NamedView): void {
    if (entry.expiry) clearTimeout(entry.expiry);
    this.named.delete(name);
    try {
      entry.view.broadcaster.stop();
      entry.stopFocus();
      entry.handle.dispose();
    } catch (error) {
      // One view's teardown must not keep the others or the listener open.
      noteSuppressedError("ipc-views.close", error, "best-effort");
    }
  }
}
