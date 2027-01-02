// ── Session host ───────────────────────────────────────────────────────────
// This runtime's live conversations (`SessionScope`s). The host itself is the
// runtime's `LiveSessionHost`; this builds it from the GUI server's scopes.
//
// `ctx.sessionId` / `ctx.store` / `ctx.agentController` (and the other
// session fields on `ctx`) are read-only views of the FOCUSED scope, for
// focus-level code only: IPC defaults, boot, settings fan-out.
import { grantedFoldersChanged } from "./granted-folders.js";
import { effectiveWorkingFolder } from "@mokun/runtime";
import { endShellSessionWork, LiveSessionHost, rewindUndoRow } from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import {
  createSessionScope,
  disposeSessionScope,
  isScopeBusy,
  type SessionScope,
  type SessionScopeInit
} from "./session-scope.js";

/** This runtime's live conversations: the runtime's host, built from the GUI server's scopes. */
export class SessionHost extends LiveSessionHost<SessionScope, Omit<SessionScopeInit, "appState">> {
  constructor(ctx: GuiRuntimeContext) {
    super({
      createScope: (init, hooks) => createSessionScope(ctx, init, hooks),
      disposeScope: (scope, options) => disposeSessionScope(ctx, scope, options),
      isBusy: (scope) => isScopeBusy(scope),
      offersUndo: (scope) => rewindUndoRow(scope.store) !== undefined,
      endSessionWork: (sessionId) => endShellSessionWork(sessionId),
      runStarted: (sessionId) => ctx.abortIdlePromptFork(sessionId),
      focusedRunEnded: (scope) => ctx.debounceIdleForkPass(scope),
      // The live scope owns its project / folder / pins now.
      scopeRegistered: (scope) => ctx.unsavedSessions.forget(scope.sessionId),
      // Its working folder is a knowledge source while the scope is live, and its watcher goes with it.
      scopeOpened: (scope) => {
        if (effectiveWorkingFolder(ctx, scope)) grantedFoldersChanged(ctx);
      },
      scopeClosed: (scope) => {
        if (effectiveWorkingFolder(ctx, scope)) grantedFoldersChanged(ctx);
      },
      beforeIdleRelease: (scope) => ctx.scheduleIdleForkPass(scope)
    });
  }
}

/**
 * Turn the session fields of `ctx` into read-only views of the focused scope.
 * Assigning one is a type error (they are `readonly`) and a runtime error.
 */
export function installFocusedSessionView(ctx: GuiRuntimeContext, host: SessionHost): void {
  const view = <K extends keyof SessionScope>(key: K) => ({
    enumerable: true,
    get: () => host.focused[key]
  });
  Object.defineProperties(ctx, {
    sessionHost: { enumerable: true, value: host },
    sessionId: view("sessionId"),
    store: view("store"),
    agentController: view("controller"),
    checkpointManager: view("checkpointManager"),
    codeRepairSession: view("codeRepairSession"),
    chatWorkingFolder: {
      enumerable: true,
      get: () => effectiveWorkingFolder(ctx, host.focused)?.path ?? null
    },
    sessionChatPins: view("pins"),
    sessionWorkspaceOverride: view("workspaceOverride")
  });
}
