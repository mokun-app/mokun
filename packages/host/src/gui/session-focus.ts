// ── Session focus ──────────────────────────────────────────────────────────
// Making a conversation live and showing it. Live conversations are
// `SessionScope`s owned by `ctx.sessionHost`; focusing one never cancels
// another (a busy chat keeps running in the background, an idle one is saved
// and disposed by the host).
import path from "node:path";
import {
  loadProjectSettings,
  markSessionOpened,
  restoreSessionMessages,
  restoreTodosFromSession,
  saveProjectSettings,
  sessionStoredRevision,
  timeSessionOp
} from "@mokun/runtime";
import { appDefaultPickOf, sessionPickOf } from "@mokun/runtime";
import { projectRootOf } from "@mokun/runtime";
import { reapplyRunGrants } from "@mokun/runtime";
import { agentRunHub } from "@mokun/runtime";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import type { SessionScope } from "./session-scope.js";
import { loadSessionMigrating, saveSessionScope } from "./session-persist.js";

/** What a window or view moves: its shown conversation, and the two ways to show another. */
export interface ShownChat {
  hasFocus(): boolean;
  focused(): SessionScope;
  /** The shown conversation's id. */
  sessionId(): string;
  /** Show a conversation here (opens it when it is not live). */
  switchTo(sessionId: string): void;
  /** A new conversation, shown here unless it is a `background` one. */
  createSession: GuiRuntimeContext["doCreateSession"];
}

/** The window's: the host's focus, moved through the context's focus-level functions. */
export function windowChat(ctx: GuiRuntimeContext): ShownChat {
  return {
    hasFocus: () => ctx.sessionHost.hasFocus(),
    focused: () => ctx.sessionHost.focused,
    sessionId: () => ctx.sessionId,
    switchTo: (sessionId) => ctx.doSwitchSession(sessionId),
    createSession: (...args) => ctx.doCreateSession(...args)
  };
}

/**
 * Make a conversation live: its persisted record (restored transcript, pick,
 * project, folder, pins) or, without a file, an empty chat attributed to
 * `targetWorkspace`. Returns the existing scope when it already is live.
 */
export function openSessionScope(
  ctx: GuiRuntimeContext,
  sessionId: string,
  targetWorkspace?: string | null
): SessionScope {
  const live = ctx.sessionHost.get(sessionId);
  if (live) return live;
  return timeSessionOp(
    "open.scope",
    () => {
      // Read before the record: a peer's write in between is adopted later, never missed.
      const recordRevision = sessionStoredRevision(sessionId);
      const record = loadSessionMigrating(ctx, sessionId);
      const messages = record ? restoreSessionMessages(record.messages) : [];
      const scope = ctx.sessionHost.open({
        sessionId,
        record,
        recordRevision,
        // Stamp the session's own project first — even an empty shell may
        // already belong to one (created, then abandoned before the first message).
        workspaceOverride:
          record?.workspaceRoot ??
          targetWorkspace ??
          ctx.unsavedSessions.peek(sessionId)?.workspaceOverride ??
          null,
        modelPick: record ? sessionPickOf(ctx, record) : appDefaultPickOf(ctx),
        messages,
        todos: record ? restoreTodosFromSession(record, messages) : [],
        activeTodoObligationEpochId: record?.activeTodoObligationEpochId ?? null
      });
      if (record) {
        reapplyRunGrants(ctx, sessionId, record, agentRunHub(ctx).ledger.get(sessionId));
      }
      return scope;
    },
    { sessionId }
  );
}

/** Show a live conversation and remember it as ITS project's active one. */
export function focusSessionScope(ctx: GuiRuntimeContext, scope: SessionScope): void {
  ctx.sessionHost.focus(scope.sessionId);
  // The first focus of a run chat reads the run.
  if (markSessionOpened(scope.sessionId)) {
    agentRunHub(ctx).ledger.noteOpened(scope.sessionId, Date.now());
  }
  // An incognito chat is never reopened: the next launch shows the last saved one.
  if (scope.incognito) return;
  const root = projectRootOf(ctx, scope);
  if (root === path.resolve(ctx.workspaceRoot)) {
    ctx.settings = { ...ctx.settings, activeSessionId: scope.sessionId };
    ctx.persistProjectSettings(ctx.settings);
    return;
  }
  // Another project this runtime serves: only its "last chat" moves, in its
  // own file (the runtime's settings stay the process project's).
  const other = loadProjectSettings(root, ctx.configDir);
  if (other.activeSessionId === scope.sessionId) return;
  saveProjectSettings(root, { ...other, activeSessionId: scope.sessionId }, ctx.configDir);
}

/**
 * Focus another conversation. Re-opening the focused chat (e.g. tapping back
 * into a generating chat) is a no-op — the client already has its live state
 * and opens no switch gate for it. Leaving a chat persists it only when its
 * store moved since the last save (autosave covers message-count changes alone).
 */
export function switchFocusedSession(ctx: GuiRuntimeContext, id: string): void {
  const previous = ctx.sessionHost.hasFocus() ? ctx.sessionHost.focused : null;
  if (previous?.sessionId === id) return;
  timeSessionOp(
    "switch.total",
    () => {
      if (previous?.dirty) {
        timeSessionOp("switch.savePrev", () => saveSessionScope(ctx, previous), {
          sessionId: previous.sessionId
        });
      }
      focusSessionScope(ctx, openSessionScope(ctx, id));
    },
    { sessionId: id }
  );
  // Consolidation is an alien full rewrite — session change only, never
  // chained after an idle fork pass.
  ctx.scheduleMemoryConsolidation();
}
