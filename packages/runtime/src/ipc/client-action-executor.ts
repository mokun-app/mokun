/** Runs one IPC action for one client: localized answer, audited approval, self-revoke. */

import type { IncomingMessage } from "node:http";
import { resolveDisplayLocale, UI_LOCALE_HEADER } from "../utils/display-locale.js";
import type { IpcActionRouter } from "./action-router.js";
import {
  approvalAuditDetail,
  COMPANION_APPROVAL_METHODS,
  COMPANION_REVOKE_SELF_METHOD,
  type CompanionAccess,
  type IpcClientIdentity
} from "./companion-access.js";
import type { IpcActionExecutor } from "./ipc-http.js";
import { IpcRequestError } from "./ipc-request-error.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";
import type { IpcAuditEvent } from "./ipc-server-options.js";
import { localizeActionResult } from "./localized-state.js";
import { assertIpcMethodAuthorized, type IpcClientAuthTier } from "./method-risk-map.js";
import type { DeviceSockets } from "./ws-handler.js";

export interface ClientActionParts {
  deps: IpcServerDeps;
  actionRouter: IpcActionRouter;
  clientAuthTier: IpcClientAuthTier;
  companionAccess: CompanionAccess | undefined;
  deviceSockets: DeviceSockets;
  emitAudit(type: IpcAuditEvent["type"], remote: string, detail?: string, device?: string): void;
}

export function createClientActionExecutor(
  parts: ClientActionParts,
  req: IncomingMessage,
  identity: IpcClientIdentity
): IpcActionExecutor {
  const locale = resolveDisplayLocale(req.headers?.[UI_LOCALE_HEADER]);
  return async (method, params, sessionId, signal) => {
    if (method === COMPANION_REVOKE_SELF_METHOD)
      return revokeOwnDevice(parts, req, identity, params);
    // An action goes on after its response (deadline, caller gone): held until it settled.
    const settled = parts.deps.runtimeLifecycle?.requestStarted("action");
    const answer = await parts.actionRouter
      .execute(method, params, sessionId, signal)
      .finally(() => settled?.());
    const result = localizeActionResult(method, answer, locale);
    if (identity.kind === "device" && COMPANION_APPROVAL_METHODS.has(method)) {
      const remote = req.socket?.remoteAddress ?? "unknown";
      parts.emitAudit("approval", remote, approvalAuditDetail(method, params), identity.name);
    }
    return result;
  };
}

/**
 * The device behind this request's token leaves. The id comes from the identity the token
 * resolved to; the body is never read for one. Same cut-off as the Mac's revoke; the audit
 * shows the phone leaving, which the clients already render.
 */
function revokeOwnDevice(
  parts: ClientActionParts,
  req: IncomingMessage,
  identity: IpcClientIdentity,
  params: unknown
): { revoked: boolean } {
  assertIpcMethodAuthorized(
    COMPANION_REVOKE_SELF_METHOD,
    parts.clientAuthTier,
    params,
    parts.deps.companionSurface
  );
  if (identity.kind !== "device" || !parts.companionAccess) {
    throw new IpcRequestError(403, "Only a paired phone can remove itself");
  }
  const revoked = parts.companionAccess.revokeDevice(identity.id);
  if (revoked) {
    parts.deviceSockets.disconnect(identity.id);
    parts.emitAudit(
      "ws_disconnect",
      req.socket?.remoteAddress ?? "unknown",
      "signed out",
      identity.name
    );
  }
  return { revoked };
}
