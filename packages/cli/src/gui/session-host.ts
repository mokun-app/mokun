// ── Session host ───────────────────────────────────────────────────────────
// The one owner of this runtime's live conversations (`SessionScope`s). It
// creates, focuses, keeps and disposes them; there is no second "active
// session" field anywhere. Focus is not a run: focusing never cancels — only
// an explicit cancel, deleting the session or shutdown does. A scope that is
// neither focused nor busy (running, or waiting on the user) is saved and
// disposed, so memory stays bounded by what is actually live — except a
// background chat whose run failed or stopped without finishing (`blocked`),
// kept until focused once so its row (error / outcome) reaches the clients.
//
// `ctx.sessionId` / `ctx.store` / `ctx.agentController` (and the other
// session fields on `ctx`) are read-only views of the FOCUSED scope, for
// focus-level code only: IPC defaults, boot, settings fan-out.
import { grantedFoldersChanged } from "./granted-folders.js";
import { effectiveWorkingFolder } from "./project-context.js";
import { sessionEndReasonOf, type SessionEndReason } from "./session-hook-events.js";
import {
  endShellSessionWork,
  sessionActivityKey,
  type AppScopedState,
  type SessionShellGrantsState
} from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import {
  createSessionScope,
  disposeSessionScope,
  isScopeBusy,
  type SessionScope,
  type SessionScopeInit
} from "./session-scope.js";

export class SessionHost {
  private readonly scopes = new Map<string, SessionScope>();
  private focusedId: string | null = null;
  private readonly focusListeners = new Set<(scope: SessionScope) => void>();
  private readonly activityListeners = new Set<() => void>();
  private readonly folderListeners = new Set<() => void>();
  private readonly activityKeys = new Map<string, string>();
  /** Background chats whose run failed / was blocked: kept live until focused once, so the row is seen. */
  private readonly unseenFailures = new Set<string>();
  /**
   * Chats whose run completed while not focused and that were not opened since:
   * the sidebar's done dot. Ids only — the chat itself is released as usual.
   */
  private readonly completedUnseen = new Set<string>();
  /** Chats an IPC action opened in the background, kept until it lets go (`hold`). */
  private readonly holds = new Map<string, number>();
  /**
   * What a released chat's shell grants had learned (denials, first-run claims,
   * the user's answers), for the scope its next send opens. Ends with the chat.
   */
  private readonly shellGrantStates = new Map<string, SessionShellGrantsState>();

  constructor(private readonly ctx: GuiRuntimeContext) {}

  /** The conversation the clients show. */
  get focused(): SessionScope {
    const scope = this.focusedId ? this.scopes.get(this.focusedId) : undefined;
    if (!scope) throw new Error("No focused session");
    return scope;
  }

  hasFocus(): boolean {
    return this.focusedId !== null && this.scopes.has(this.focusedId);
  }

  get(sessionId: string): SessionScope | undefined {
    return this.scopes.get(sessionId);
  }

  liveScopes(): SessionScope[] {
    return [...this.scopes.values()];
  }

  /** True while any conversation of this runtime is mid-run. */
  anyGenerating(): boolean {
    return this.liveScopes().some((scope) => {
      const state = scope.store.getState();
      return state.generating || state.isLoading;
    });
  }

  /** Make `init.sessionId` live (no-op when it already is). Does not focus. */
  open(init: Omit<SessionScopeInit, "appState">): SessionScope {
    const existing = this.scopes.get(init.sessionId);
    if (existing) return existing;
    const scope = createSessionScope(
      this.ctx,
      {
        ...init,
        ...(this.shellGrantStates.has(init.sessionId) && !init.incognito
          ? { shellGrantsState: this.shellGrantStates.get(init.sessionId)! }
          : {}),
        ...(this.hasFocus() ? { appState: this.focused.store.getState() } : {})
      },
      {
        onRunStarted: () => this.ctx.abortIdlePromptFork(),
        onRunEnded: (ended) => {
          if (ended.sessionId === this.focusedId) {
            this.ctx.debounceIdleForkPass(ended);
          }
          // A background chat that finished goes now (its fork runs at disposal).
          this.releaseIfIdle(ended);
        }
      }
    );
    this.scopes.set(scope.sessionId, scope);
    // The live scope owns its project / folder / pins now.
    this.ctx.unsavedSessions.forget(scope.sessionId);
    this.activityKeys.set(scope.sessionId, sessionActivityKey(scope.store.getState()));
    let lastOutcome = scope.store.getState().lastRunOutcome;
    scope.store.subscribe((state) => {
      // The outcome lands when the run settles, after the generating edge;
      // a late error after a cancel is not a new run ending.
      if (state.lastRunOutcome !== lastOutcome) {
        const settled = lastOutcome === undefined;
        lastOutcome = state.lastRunOutcome;
        const needsAttention = lastOutcome === "failed" || lastOutcome === "blocked";
        if (settled && needsAttention && scope.sessionId !== this.focusedId) {
          this.unseenFailures.add(scope.sessionId);
        }
        if (settled && lastOutcome === "completed" && scope.sessionId !== this.focusedId) {
          this.completedUnseen.add(scope.sessionId);
        }
      }
      // A new run replaces the finished one the dot stood for.
      if (state.generating) this.completedUnseen.delete(scope.sessionId);
      // Only a changed status row reaches the clients (not every token).
      const key = sessionActivityKey(state);
      if (
        this.scopes.get(scope.sessionId) === scope &&
        key !== this.activityKeys.get(scope.sessionId)
      ) {
        this.activityKeys.set(scope.sessionId, key);
        this.notifyActivity();
      }
      // An answered background ask can leave the scope idle without a run edge.
      this.releaseIfIdle(scope);
    });
    // Its working folder is a knowledge source now that the scope is live.
    if (effectiveWorkingFolder(this.ctx, scope)) grantedFoldersChanged(this.ctx);
    this.notifyActivity();
    return scope;
  }

  /**
   * Show `sessionId` (already live). The previous focus keeps running when it
   * is busy and is saved + disposed otherwise — except an incognito chat:
   * leaving it ends it (a run is cancelled, its data purged). Listeners (IPC
   * rebinding, MCP project context) run after the switch.
   */
  focus(sessionId: string): SessionScope {
    const scope = this.scopes.get(sessionId);
    if (!scope) throw new Error(`Session ${sessionId} is not live`);
    const previous = this.focusedId ? this.scopes.get(this.focusedId) : undefined;
    if (previous === scope) return scope;
    this.focusedId = sessionId;
    this.unseenFailures.delete(sessionId);
    if (this.completedUnseen.delete(sessionId)) this.notifyActivity();
    // Load this chat's KV ahead of its next submit (skipped while another runs).
    scope.controller.prefetchKvSlot();
    for (const listener of this.focusListeners) listener(scope);
    if (previous?.incognito) this.dispose(previous.sessionId, { save: false });
    else if (previous) this.releaseIfIdle(previous);
    return scope;
  }

  onFocusChange(listener: (scope: SessionScope) => void): () => void {
    this.focusListeners.add(listener);
    return () => this.focusListeners.delete(listener);
  }

  /** A conversation's working folder was attached, changed or detached, or one with a folder opened / went away. */
  onFoldersChange(listener: () => void): () => void {
    this.folderListeners.add(listener);
    return () => this.folderListeners.delete(listener);
  }

  notifyFoldersChanged(): void {
    for (const listener of this.folderListeners) listener();
  }

  /** Any live conversation's status changed, or one opened / went away. */
  onActivityChange(listener: () => void): () => void {
    this.activityListeners.add(listener);
    return () => this.activityListeners.delete(listener);
  }

  /** Chats whose run completed in the background and that were not opened since. */
  unseenCompletions(): string[] {
    return [...this.completedUnseen];
  }

  private notifyActivity(): void {
    for (const listener of this.activityListeners) listener();
  }

  /**
   * Remove a conversation now (deleted: `save: false`; a live run is cancelled).
   * Ending it also reaps the background shell tasks it started — even when the
   * chat was released earlier and is no longer live.
   */
  dispose(sessionId: string, options: { save: boolean; reason?: SessionEndReason }): void {
    if (sessionEndReasonOf(options)) endShellSessionWork(sessionId);
    // A deleted chat has nothing left to open; a released one keeps its dot.
    if (!options.save && this.completedUnseen.delete(sessionId)) this.notifyActivity();
    if (!options.save) this.shellGrantStates.delete(sessionId);
    const scope = this.scopes.get(sessionId);
    if (!scope) return;
    // A released chat goes on where it left off; a deleted or incognito one keeps nothing.
    if (options.save && !scope.incognito) {
      this.shellGrantStates.set(sessionId, scope.shellGrants.snapshot());
    }
    this.scopes.delete(sessionId);
    this.activityKeys.delete(sessionId);
    this.unseenFailures.delete(sessionId);
    if (this.focusedId === sessionId) this.focusedId = null;
    disposeSessionScope(this.ctx, scope, options);
    // Its folder's watcher goes with it.
    if (effectiveWorkingFolder(this.ctx, scope)) grantedFoldersChanged(this.ctx);
    this.notifyActivity();
  }

  /** App-scoped state (MCP counters, skills version, …) shown alike by every live store. */
  updateAppState(patch: Partial<AppScopedState>): void {
    for (const scope of this.scopes.values()) {
      scope.store.setState((prev) => ({ ...prev, ...patch }));
    }
  }

  /**
   * Keep a live, unfocused chat from being released while idle — an action
   * that opened it in the background is still starting its run. The returned
   * function lets go (idempotent); the usual idle policy applies after that.
   */
  hold(sessionId: string): () => void {
    this.holds.set(sessionId, (this.holds.get(sessionId) ?? 0) + 1);
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      const left = (this.holds.get(sessionId) ?? 1) - 1;
      if (left > 0) this.holds.set(sessionId, left);
      else this.holds.delete(sessionId);
      const scope = this.scopes.get(sessionId);
      if (scope) this.releaseIfIdle(scope);
    };
  }

  /** Process exit: cancel every run and save every conversation. */
  shutdown(): void {
    for (const sessionId of [...this.scopes.keys()]) {
      this.dispose(sessionId, { save: true, reason: "shutdown" });
    }
  }

  private releaseIfIdle(scope: SessionScope): void {
    if (scope.sessionId === this.focusedId) return;
    if (this.scopes.get(scope.sessionId) !== scope || isScopeBusy(scope)) return;
    if (this.unseenFailures.has(scope.sessionId) || this.holds.has(scope.sessionId)) return;
    // Deferred: a store notification may still be dispatching to other listeners.
    queueMicrotask(() => {
      if (scope.sessionId === this.focusedId || isScopeBusy(scope)) return;
      // Another listener of the same update may have marked it unseen.
      if (this.unseenFailures.has(scope.sessionId)) return;
      if (this.holds.has(scope.sessionId)) return;
      if (this.scopes.get(scope.sessionId) !== scope) return;
      this.ctx.scheduleIdleForkPass(scope);
      this.dispose(scope.sessionId, { save: true });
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
