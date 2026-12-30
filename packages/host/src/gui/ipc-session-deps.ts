// ── Conversation-bound IPC deps ───────────────────────────────────────────
// What an IPC action reads or changes about ONE conversation: its store,
// controller, checkpoints, working folder and composer pins. The focused
// chat's come through the deps getters; an action whose envelope names
// another live chat gets that chat's (`sessionDeps`) — one builder for both.
import {
  readSession,
  validateWorkingFolderGrant,
  type IpcServerDeps,
  type SessionScopedIpcDeps
} from "@mokun/runtime";

import { focusedProjectOf, hostFocusCell, type FocusCell } from "./focus-cell.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { effectiveWorkingFolder, projectOf, projectRootOf } from "@mokun/runtime";
import { openSessionScope } from "./session-focus.js";
import { isScopeBusy, type SessionScope } from "./session-scope.js";
import { claimScopeForRun } from "./session-peer-sync.js";
import { applyChatWorkingFolder, saveSessionScope } from "./session-persist.js";
import { patchLiveSessionPins } from "./session-pins-wiring.js";
import { chatProjectRootFor, scopeWorkingCopyRoot } from "./session-worktree-wiring.js";

type SessionBoundDeps = Required<SessionScopedIpcDeps>;

export function sessionScopedIpcDeps(
  ctx: GuiRuntimeContext,
  scope: SessionScope
): SessionBoundDeps {
  return {
    store: scope.store,
    agentController: scope.controller,
    checkpointManager: scope.checkpointManager,
    workspaceRoot: projectRootOf(ctx, scope),
    getWorkingCopyRoot: () => scopeWorkingCopyRoot(ctx, scope),
    getWorkingFolder: () => effectiveWorkingFolder(ctx, scope)?.path ?? null,
    getWorkingFolderOrigin: () => effectiveWorkingFolder(ctx, scope)?.origin ?? null,
    setChatWorkingFolder: (raw: string | null) => {
      if (!ctx.isChatMode) {
        return { success: false, error: "Working folders are for chat mode." };
      }
      if (raw == null || !String(raw).trim()) {
        applyChatWorkingFolder(ctx, scope, null);
        return { success: true, path: null };
      }
      const grant = validateWorkingFolderGrant(raw);
      if (!grant.ok) return { success: false, error: grant.error };
      applyChatWorkingFolder(ctx, scope, grant.path);
      return { success: true, path: grant.path };
    },
    getSessionChatPins: () => scope.pins,
    patchSessionPins: (input) => ({ success: true, ...patchLiveSessionPins(ctx, scope, input) }),
    getBrowserPane: () => scope.browserPane,
    isDesignChat: () => projectOf(ctx, scope).designProject,
    persistSession: () => saveSessionScope(ctx, scope, { emptied: true }),
    claimForRun: () => claimScopeForRun(ctx, scope)
  };
}

/** The deps fields that follow focus (read at call time) plus the routing hooks. */
export function focusedSessionIpcDeps(
  ctx: GuiRuntimeContext,
  cell: FocusCell = hostFocusCell(ctx)
): SessionBoundDeps &
  Required<
    Pick<
      IpcServerDeps,
      | "sessionDeps"
      | "openSessionDeps"
      | "liveSessionStores"
      | "unseenCompletions"
      | "shellTaskRoots"
      | "subscribeSessionActivity"
      | "externalSessionActivity"
    >
  > {
  const focused = (): SessionBoundDeps => sessionScopedIpcDeps(ctx, cell.focused());
  return {
    // The focused conversation: processors read these at call time, so a
    // focus change re-routes every action without rebuilding the deps.
    get store() {
      return cell.store();
    },
    get agentController() {
      return cell.controller();
    },
    get checkpointManager() {
      return cell.checkpointManager();
    },
    // The project on screen; a file call may name the chat's own folder instead (`root`).
    get workspaceRoot() {
      return focusedProjectOf(ctx, cell).root;
    },
    getWorkingCopyRoot: () => focused().getWorkingCopyRoot(),
    getWorkingFolder: () => focused().getWorkingFolder(),
    getWorkingFolderOrigin: () => focused().getWorkingFolderOrigin(),
    setChatWorkingFolder: (raw) => focused().setChatWorkingFolder(raw),
    getSessionChatPins: () => focused().getSessionChatPins(),
    patchSessionPins: (input) => focused().patchSessionPins(input),
    getBrowserPane: () => focused().getBrowserPane(),
    isDesignChat: () => focusedProjectOf(ctx, cell).designProject,
    persistSession: () => focused().persistSession(),
    claimForRun: () => focused().claimForRun(),
    sessionDeps: (sessionId) => {
      const scope = ctx.sessionHost.get(sessionId);
      return scope ? sessionScopedIpcDeps(ctx, scope) : null;
    },
    openSessionDeps: (sessionId) => openBackgroundSession(ctx, sessionId, cell),
    liveSessionStores: () => ctx.sessionHost.liveScopes().map((scope) => scope.store),
    unseenCompletions: () => ctx.sessionHost.unseenCompletions(),
    shellTaskRoots: () => {
      const focused = cell.focused();
      return [focused.controller.workspaceRoot, chatProjectRootFor(ctx, focused)];
    },
    subscribeSessionActivity: (listener) => {
      const own = ctx.sessionHost.onActivityChange(listener);
      const code = phoneCodeActivity(ctx, cell)?.subscribe(listener);
      return () => {
        own();
        code?.();
      };
    },
    externalSessionActivity: () => phoneCodeActivity(ctx, cell)?.current() ?? {}
  };
}

/** The Mac's code chats' activity reaches the phone's view only: the window has its own code windows. */
function phoneCodeActivity(ctx: GuiRuntimeContext, cell: FocusCell) {
  return cell.audience === "phone" ? ctx.codeActivity : undefined;
}

/** How long a chat opened for a send is held while its run has not started. */
const BACKGROUND_OPEN_HOLD_MS = 15_000;

/**
 * A saved chat (or one created in the background and not yet saved) made live
 * WITHOUT focus, held until the action is done and its run has started — the
 * send path awaits hooks and attachments before the run is busy, and an idle
 * unfocused scope would be released in between.
 */
export function openBackgroundSession(
  ctx: GuiRuntimeContext,
  sessionId: string,
  view: Pick<FocusCell, "assertMayOpen"> = hostFocusCell(ctx)
): { deps: SessionScopedIpcDeps; release: () => void } | null {
  if (!readSession(sessionId) && !ctx.unsavedSessions.peek(sessionId)) return null;
  view.assertMayOpen(sessionId);
  const scope = openSessionScope(ctx, sessionId);
  const letGo = ctx.sessionHost.hold(sessionId);
  return {
    deps: sessionScopedIpcDeps(ctx, scope),
    release: () => {
      if (isScopeBusy(scope)) {
        letGo();
        return;
      }
      const timer = setTimeout(done, BACKGROUND_OPEN_HOLD_MS);
      timer.unref?.();
      const unsubscribe = scope.store.subscribe(() => {
        if (isScopeBusy(scope)) done();
      });
      function done(): void {
        clearTimeout(timer);
        unsubscribe();
        letGo();
      }
    }
  };
}
