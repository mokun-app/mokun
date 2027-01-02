// ── Live session host ──────────────────────────────────────────────────────
// The one owner of a runtime's live conversations. It makes them live, focuses,
// keeps and disposes them; there is no second "active session" field anywhere.
// Focus is not a run: focusing never cancels — only an explicit cancel,
// deleting the session or shutdown does. A scope that is neither focused nor
// busy (running, or waiting on the user) is saved and disposed, so memory stays
// bounded by what is actually live — except a background chat with a message
// still to send, and one whose run failed or stopped without finishing
// (`blocked`), kept until focused once so its row (error / outcome) reaches the
// clients.
//
// What a scope is made of belongs to the host process: it hands in how one is
// built and taken down (`LiveSessionHostDeps`).
import type { AgentStore } from "../store/agent-store.js";
import type { AgentState } from "../../contracts/agent-state.js";
import type { AppScopedState } from "../store/agent-store-session-reducers.js";
import type { SessionShellGrantsState } from "../../permissions/session-shell-grants.js";
import { hasUnsentComposerItems } from "../composer-queue.js";
import { sessionActivityKey } from "./session-activity.js";

export type SessionEndReason = "deleted" | "shutdown";

export interface SessionDisposeOptions {
  save: boolean;
  reason?: SessionEndReason;
}

/**
 * Whether a dispose ends the conversation. An idle chat leaving memory does
 * not (it can reopen); a deleted one or the runtime shutting down does.
 */
export function sessionEndReasonOf(options: SessionDisposeOptions): SessionEndReason | undefined {
  return options.reason ?? (options.save ? undefined : "deleted");
}

/** What the host reads of a live conversation. */
export interface HostedScope {
  readonly sessionId: string;
  readonly incognito?: boolean;
  readonly store: AgentStore;
  readonly controller: { prefetchKvSlot(): void };
  readonly shellGrants: { snapshot(): SessionShellGrantsState };
}

/** What a scope is opened from; the host adds what the chat's previous scope learned and the app-scoped state. */
export interface HostedScopeInit {
  sessionId: string;
  incognito?: boolean;
}

export interface LiveSessionHostDeps<S extends HostedScope, I extends HostedScopeInit> {
  createScope(
    init: I & { shellGrantsState?: SessionShellGrantsState; appState?: AgentState },
    hooks: { onRunStarted: (scope: S) => void; onRunEnded: (scope: S) => void }
  ): S;
  disposeScope(scope: S, options: SessionDisposeOptions): void;
  /** Running, or waiting on the user. */
  isBusy(scope: S): boolean;
  /** Idle, but it offers something that lives in memory only (undoing a restore). */
  offersUndo(scope: S): boolean;
  /** The conversation ended: stop the background work it started. */
  endSessionWork(sessionId: string): void;
  /** A run started in this chat. */
  runStarted(sessionId: string): void;
  /** A run of the focused conversation ended. */
  focusedRunEnded(scope: S): void;
  /** `scope` is in the host's table; it owns its conversation's state from here on. */
  scopeRegistered(scope: S): void;
  /** `scope` is live now and its store is followed. */
  scopeOpened(scope: S): void;
  /** `scope` was disposed. */
  scopeClosed(scope: S): void;
  /** An idle background scope is about to be saved and disposed. */
  beforeIdleRelease(scope: S): void;
}

/** Counts per chat; a chat at zero leaves the map. */
function adjust(counts: Map<string, number>, sessionId: string, by: 1 | -1): void {
  const next = (counts.get(sessionId) ?? 0) + by;
  if (next > 0) counts.set(sessionId, next);
  else counts.delete(sessionId);
}

export class LiveSessionHost<S extends HostedScope, I extends HostedScopeInit> {
  private readonly scopes = new Map<string, S>();
  private focusedId: string | null = null;
  private readonly focusListeners = new Set<(scope: S) => void>();
  private readonly activityListeners = new Set<() => void>();
  private readonly folderListeners = new Set<() => void>();
  private readonly activityKeys = new Map<string, string>();
  /** Background chats whose run failed / was blocked or whose pull request waits for the user: kept live until focused once, so the row is seen. */
  private readonly unseenAttention = new Set<string>();
  /**
   * Chats whose run completed while not focused and that were not opened since:
   * the sidebar's done dot. Ids only — the chat itself is released as usual.
   */
  private readonly completedUnseen = new Set<string>();
  /** Chats an IPC action opened in the background, kept until it lets go (`hold`). */
  private readonly holds = new Map<string, number>();
  /** Chats a client view other than the focus shows (`show`), and those among them a user is at. */
  private readonly shown = new Map<string, number>();
  private readonly read = new Map<string, number>();
  /**
   * What a released chat's shell grants had learned (denials, first-run claims,
   * the user's answers), for the scope its next send opens. Ends with the chat.
   */
  private readonly shellGrantStates = new Map<string, SessionShellGrantsState>();

  constructor(private readonly deps: LiveSessionHostDeps<S, I>) {}

  /** The conversation the clients show. */
  get focused(): S {
    const scope = this.focusedId ? this.scopes.get(this.focusedId) : undefined;
    if (!scope) throw new Error("No focused session");
    return scope;
  }

  hasFocus(): boolean {
    return this.focusedId !== null && this.scopes.has(this.focusedId);
  }

  get(sessionId: string): S | undefined {
    return this.scopes.get(sessionId);
  }

  liveScopes(): S[] {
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
  open(init: I): S {
    const existing = this.scopes.get(init.sessionId);
    if (existing) return existing;
    const scope = this.deps.createScope(
      {
        ...init,
        ...(this.shellGrantStates.has(init.sessionId) && !init.incognito
          ? { shellGrantsState: this.shellGrantStates.get(init.sessionId)! }
          : {}),
        ...(this.hasFocus() ? { appState: this.focused.store.getState() } : {})
      },
      {
        onRunStarted: () => this.deps.runStarted(init.sessionId),
        onRunEnded: (ended) => {
          if (ended.sessionId === this.focusedId) {
            this.deps.focusedRunEnded(ended);
          }
          // A background chat that finished goes now (its fork runs at disposal).
          this.releaseIfIdle(ended);
        }
      }
    );
    this.scopes.set(scope.sessionId, scope);
    this.deps.scopeRegistered(scope);
    this.activityKeys.set(scope.sessionId, sessionActivityKey(scope.store.getState()));
    let lastOutcome = scope.store.getState().lastRunOutcome;
    let lastWaits = scope.store.getState().pullRequestWaits;
    scope.store.subscribe((state) => {
      // The outcome lands when the run settles, after the generating edge;
      // a late error after a cancel is not a new run ending.
      if (state.lastRunOutcome !== lastOutcome) {
        const settled = lastOutcome === undefined;
        lastOutcome = state.lastRunOutcome;
        const needsAttention = lastOutcome === "failed" || lastOutcome === "blocked";
        if (settled && needsAttention && !this.isRead(scope.sessionId)) {
          this.unseenAttention.add(scope.sessionId);
        }
        if (settled && lastOutcome === "completed" && !this.isRead(scope.sessionId)) {
          this.completedUnseen.add(scope.sessionId);
        }
      }
      if (state.pullRequestWaits !== lastWaits) {
        lastWaits = state.pullRequestWaits;
        if (lastWaits && !this.isRead(scope.sessionId)) this.unseenAttention.add(scope.sessionId);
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
    this.deps.scopeOpened(scope);
    this.notifyActivity();
    return scope;
  }

  /**
   * Show `sessionId` (already live). The previous focus keeps running when it
   * is busy and is saved + disposed otherwise — except an incognito chat:
   * leaving it ends it (a run is cancelled, its data purged) unless another
   * view still shows it. Listeners (IPC rebinding, MCP project context) run
   * after the switch.
   */
  focus(sessionId: string): S {
    const scope = this.scopes.get(sessionId);
    if (!scope) throw new Error(`Session ${sessionId} is not live`);
    const previous = this.focusedId ? this.scopes.get(this.focusedId) : undefined;
    if (previous === scope) return scope;
    this.focusedId = sessionId;
    this.markRead(sessionId);
    // Load this chat's KV ahead of its next submit (skipped while another runs).
    scope.controller.prefetchKvSlot();
    for (const listener of this.focusListeners) listener(scope);
    if (previous) this.left(previous);
    return scope;
  }

  /** `sessionId` was opened where the user sees it: its unseen marks are gone. */
  markRead(sessionId: string): void {
    this.unseenAttention.delete(sessionId);
    if (this.completedUnseen.delete(sessionId)) this.notifyActivity();
  }

  /**
   * A view beside the focus shows `sessionId` (already live) until it calls the
   * returned function (idempotent): the chat is held, and leaving it elsewhere
   * does not end it. `reading`: a user is at that view, so what finishes here
   * is not unseen.
   */
  show(sessionId: string, options: { reading: boolean }): () => void {
    const letGo = this.hold(sessionId);
    adjust(this.shown, sessionId, 1);
    if (options.reading) adjust(this.read, sessionId, 1);
    let showing = true;
    return () => {
      if (!showing) return;
      showing = false;
      adjust(this.shown, sessionId, -1);
      if (options.reading) adjust(this.read, sessionId, -1);
      letGo();
    };
  }

  /** A view or the focus left an incognito chat: it ends once nothing shows it. */
  endIncognitoIfLeft(sessionId: string): void {
    if (!this.scopes.get(sessionId)?.incognito) return;
    if (sessionId === this.focusedId || this.shown.has(sessionId)) return;
    this.dispose(sessionId, { save: false });
  }

  private left(scope: S): void {
    if (scope.incognito) this.endIncognitoIfLeft(scope.sessionId);
    else this.releaseIfIdle(scope);
  }

  private isRead(sessionId: string): boolean {
    return sessionId === this.focusedId || this.read.has(sessionId);
  }

  onFocusChange(listener: (scope: S) => void): () => void {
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
  dispose(sessionId: string, options: SessionDisposeOptions): void {
    if (sessionEndReasonOf(options)) this.deps.endSessionWork(sessionId);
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
    this.unseenAttention.delete(sessionId);
    if (this.focusedId === sessionId) this.focusedId = null;
    this.deps.disposeScope(scope, options);
    this.deps.scopeClosed(scope);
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
    adjust(this.holds, sessionId, 1);
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      adjust(this.holds, sessionId, -1);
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

  /**
   * Whether an unfocused chat may leave memory now. A run that settles sends the next queued
   * message only after its store has reported idle, so a waiting message keeps the chat.
   */
  private mayLeave(scope: S): boolean {
    const { sessionId } = scope;
    return (
      sessionId !== this.focusedId &&
      this.scopes.get(sessionId) === scope &&
      !this.deps.isBusy(scope) &&
      !hasUnsentComposerItems(scope.store.getState().composerQueue) &&
      !this.deps.offersUndo(scope) &&
      !this.unseenAttention.has(sessionId) &&
      !this.holds.has(sessionId)
    );
  }

  private releaseIfIdle(scope: S): void {
    if (!this.mayLeave(scope)) return;
    // Deferred: a store notification may still be dispatching to other listeners, and one of
    // them may have given the chat a reason to stay.
    queueMicrotask(() => {
      if (!this.mayLeave(scope)) return;
      this.deps.beforeIdleRelease(scope);
      this.dispose(scope.sessionId, { save: true });
    });
  }
}
