/** What the caller of `IpcServer` configures, and the connection events it can audit. */

import type { CompanionAccess } from "./companion-access.js";
import type { IpcViewHandle } from "./ipc-views.js";
import type { IpcRouteExtension } from "./route-extension.js";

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
  /** Builds a view of its own for a local client that names one (`ipc-views.ts`); absent: one view. */
  openView?: (viewId: string) => IpcViewHandle;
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
