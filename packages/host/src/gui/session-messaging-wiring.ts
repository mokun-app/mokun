// ── Session messaging ──────────────────────────────────────────────────────
// One conversation's view of the others in this runtime, for `list_sessions`
// / `read_session` / `send_session_message`. Delivery, envelope, hop budget
// and transcript text are runtime policy (`agent/session/session-messages.ts`); this
// only resolves scopes: a live chat as it is, a saved one read from the store
// or opened in the background like an IPC send.
import path from "node:path";
import {
  listSessions,
  readSession,
  recentCheckpointWrites,
  type SessionMessagingHost
} from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { openBackgroundSession } from "./ipc-session-deps.js";
import type { SessionScope } from "./session-scope.js";
import { chatProjectRootFor } from "./session-worktree-wiring.js";

export function sessionMessagingHost(
  ctx: GuiRuntimeContext,
  scope: SessionScope
): SessionMessagingHost {
  // This chat's own project only: chats of another project are not its peers
  // (one runtime serves several projects; project isolation holds).
  const ownRoot = () => path.resolve(chatProjectRootFor(ctx, scope));
  const sameProject = (other: SessionScope): boolean =>
    path.resolve(chatProjectRootFor(ctx, other)) === ownRoot();
  const savedSessions = () => listSessions(ownRoot());
  /**
   * The one reach of every session tool: this chat, a live chat of its project
   * that is not incognito, or a saved chat of its project. `live` is absent
   * for a saved one.
   */
  const reach = (sessionId: string): { live?: SessionScope } | null => {
    const live = ctx.sessionHost.get(sessionId);
    if (live) return live !== scope && (live.incognito || !sameProject(live)) ? null : { live };
    return savedSessions().some((meta) => meta.id === sessionId) ? {} : null;
  };
  return {
    sessionId: scope.sessionId,
    selfState: () => scope.store.getState(),
    liveSessions: () => {
      const focusedId = ctx.sessionHost.hasFocus() ? ctx.sessionHost.focused.sessionId : null;
      return (
        ctx.sessionHost
          .liveScopes()
          // Another chat never sees an incognito one (it could copy it into a saved chat).
          .filter((live) => live === scope || (!live.incognito && sameProject(live)))
          .map((live) => ({
            state: live.store.getState(),
            focused: live.sessionId === focusedId
          }))
      );
    },
    savedSessions,
    // A sibling's writes matter only where this chat writes too: the same checkout.
    recentWrites: (sessionId) => {
      const live = ctx.sessionHost.get(sessionId);
      if (!live || (live !== scope && (live.incognito || !sameProject(live)))) return null;
      const root = path.resolve(scope.checkpointManager.workspaceRoot);
      if (path.resolve(live.checkpointManager.workspaceRoot) !== root) return null;
      return recentCheckpointWrites(live.checkpointManager);
    },
    peek: (sessionId) => {
      const reached = reach(sessionId);
      if (!reached) return null;
      if (reached.live) {
        const state = reached.live.store.getState();
        return { messages: state.messages, state };
      }
      const stored = readSession(sessionId);
      return stored ? { messages: stored.messages } : null;
    },
    open: (sessionId) => {
      const reached = reach(sessionId);
      if (!reached) return null;
      const { live } = reached;
      if (live) return { sessionId, store: live.store, controller: live.controller };
      const opened = openBackgroundSession(ctx, sessionId);
      if (!opened) return null;
      return {
        sessionId,
        store: opened.deps.store,
        controller: opened.deps.agentController,
        release: opened.release
      };
    }
  };
}
