// ── Which conversation a client view shows ─────────────────────────────────
// The Mac window's focus is the host's (`SessionHost.focus`). Every other view — a phone
// attached to the chat runtime or a code runtime, a second local client that names its
// view (`x-mokun-view`) — shows a conversation of its own: its switch must never move the
// window, so its IPC deps read a private cell instead. Everything a client action reads
// "the focused chat" from, or moves it with, goes through one cell.
import {
  agentRunHub,
  effectiveWorkingFolder,
  markSessionOpened,
  projectOf,
  type ForkDraft,
  type ProjectContext
} from "@mokun/runtime";

import {
  assertChatListenerMayOpenSession,
  assertCodeListenerMayOpenSession,
  assertPhoneSessionExists
} from "./companion-session-route.js";
import { openChatProjectScope } from "./chat-project-open.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { defaultChatTarget, forkSession } from "./session-create.js";
import { openSessionScope, windowChat, type ShownChat } from "./session-focus.js";
import { saveSessionScope } from "./session-persist.js";
import type { SessionScope } from "./session-scope.js";

/** `host`: a view of this machine (the window, a local client). `phone`: a companion listener's. */
export type FocusAudience = "host" | "phone";

export interface FocusCell extends ShownChat {
  readonly audience: FocusAudience;
  /** False for the window, whose focus is the host's. */
  readonly ownsFocus: boolean;
  /** The shown conversation's store, controller, checkpoints and folder, read at call time. */
  store(): SessionScope["store"];
  controller(): SessionScope["controller"];
  checkpointManager(): SessionScope["checkpointManager"];
  workingFolder(): string | null;
  forkSession(messageId: string, sessionId?: string): { sessionId: string } & ForkDraft;
  openChatProject: GuiRuntimeContext["doOpenChatProject"];
  onChange(listener: () => void): () => void;
  /** Runs when the view closes; the window never does. */
  onDispose?(listener: () => void): void;
  /** Throws when this view must not show the conversation. */
  assertMayOpen(sessionId: string): void;
}

export interface OwnFocusCell extends FocusCell {
  /** A user is at this view (it has a socket): what finishes in its chat is not unseen. */
  setReading(reading: boolean): void;
  /** Lets go of the shown chat; the view is gone. */
  dispose(): void;
}

export interface OwnFocusPolicy {
  audience: FocusAudience;
  /** Shown before the view chose a chat and once its chat is gone: the window's, or an empty one of its own. */
  unbound: "window" | "blank";
  /** Opening reads a chat as in the window, and leaving an incognito chat ends it. */
  opensLikeWindow: boolean;
  assertMayOpen(ctx: GuiRuntimeContext, sessionId: string): void;
}

export function focusedProjectOf(
  ctx: Pick<GuiRuntimeContext, "isChatMode" | "workspaceRoot" | "projects">,
  cell: FocusCell
): ProjectContext {
  return cell.hasFocus() ? projectOf(ctx, cell.focused()) : ctx.projects.get(ctx.workspaceRoot);
}

/** The Mac window's focus: the host's, switched the way every focus-level caller switches it. */
export function hostFocusCell(ctx: GuiRuntimeContext): FocusCell {
  return {
    ...windowChat(ctx),
    audience: "host",
    ownsFocus: false,
    // The runtime context's views of the focused scope (`installFocusedSessionView`).
    store: () => ctx.store,
    controller: () => ctx.agentController,
    checkpointManager: () => ctx.checkpointManager,
    workingFolder: () => ctx.chatWorkingFolder,
    forkSession: (messageId, sessionId) => ctx.doForkSession(messageId, sessionId),
    openChatProject: (input) => ctx.doOpenChatProject(input),
    onChange: (listener) => ctx.sessionHost.onFocusChange(() => listener()),
    // The window opens whatever its runtime lists.
    assertMayOpen: () => {}
  };
}

/**
 * A view's own focus. The conversation is held live while shown (the host releases an idle
 * unfocused one); the window's focus and "last chat" setting are never touched.
 */
class OwnFocus implements OwnFocusCell {
  readonly ownsFocus = true;
  readonly audience: FocusAudience;
  private shownId: string | null = null;
  /** The scope last read, to notice the same chat coming back as a new one. */
  private bound: SessionScope | undefined;
  private letGo: () => void = () => {};
  private reading = false;
  private disposed = false;
  private readonly listeners = new Set<() => void>();
  private readonly disposers = new Set<() => void>();

  constructor(
    private readonly ctx: GuiRuntimeContext,
    private readonly policy: OwnFocusPolicy
  ) {
    this.audience = policy.audience;
  }

  focused(): SessionScope {
    const live = this.live();
    if (live) {
      // A move closed the chat and opened it again: follow the new scope.
      if (this.policy.unbound === "blank" && this.bound && this.bound !== live) this.emitSoon();
      this.bound = live;
      return live;
    }
    if (this.disposed && this.bound) return this.bound;
    const lost = this.shownId !== null;
    const next =
      this.policy.unbound === "window" ? this.ctx.sessionHost.focused : this.openBlankChat();
    this.pin(next.sessionId);
    // A view bound to the scope that went away rebinds on the next tick.
    if (lost) this.emitSoon();
    this.bound = next;
    return next;
  }

  hasFocus(): boolean {
    return this.policy.unbound === "window"
      ? this.ctx.sessionHost.hasFocus()
      : this.live() !== undefined;
  }

  sessionId(): string {
    return this.focused().sessionId;
  }

  store(): SessionScope["store"] {
    return this.focused().store;
  }

  controller(): SessionScope["controller"] {
    return this.focused().controller;
  }

  checkpointManager(): SessionScope["checkpointManager"] {
    return this.focused().checkpointManager;
  }

  workingFolder(): string | null {
    return effectiveWorkingFolder(this.ctx, this.focused())?.path ?? null;
  }

  switchTo(sessionId: string): void {
    const previous = this.policy.unbound === "window" ? this.focused() : this.live();
    if (previous?.sessionId === sessionId) {
      this.markOpened(sessionId);
      return;
    }
    if (previous?.dirty) saveSessionScope(this.ctx, previous);
    const scope = openSessionScope(this.ctx, sessionId);
    this.pin(scope.sessionId);
    this.bound = scope;
    this.markOpened(scope.sessionId);
    this.emit();
  }

  /** A new chat of this view: opened without the host's focus, then shown here. */
  createSession(
    ...[skipSave, requestedWorkspace, options]: Parameters<GuiRuntimeContext["doCreateSession"]>
  ): { sessionId: string } {
    // It joins the project this view shows, as the window's joins its own.
    const workspace =
      requestedWorkspace ??
      (this.policy.unbound === "blank" ? defaultChatTarget(this.ctx, this) : undefined);
    const created = this.ctx.doCreateSession(skipSave, workspace, {
      ...options,
      unfocused: true
    });
    if (!options?.background) this.switchTo(created.sessionId);
    return created;
  }

  forkSession(messageId: string, sessionId?: string): { sessionId: string } & ForkDraft {
    return forkSession(this.ctx, messageId, sessionId, this);
  }

  openChatProject(
    input: Parameters<GuiRuntimeContext["doOpenChatProject"]>[0]
  ): ReturnType<GuiRuntimeContext["doOpenChatProject"]> {
    return openChatProjectScope(this.ctx, input, this);
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onDispose(listener: () => void): void {
    this.disposers.add(listener);
  }

  assertMayOpen(sessionId: string): void {
    this.policy.assertMayOpen(this.ctx, sessionId);
  }

  setReading(reading: boolean): void {
    // A closed view's sockets still report their close.
    if (this.disposed || !this.policy.opensLikeWindow || reading === this.reading) return;
    this.reading = reading;
    const shown = this.live();
    if (!shown) return;
    const release = this.ctx.sessionHost.show(shown.sessionId, { reading });
    this.letGo();
    this.letGo = release;
    if (reading) this.ctx.sessionHost.markRead(shown.sessionId);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.listeners.clear();
    for (const stop of this.disposers) stop();
    this.disposers.clear();
    this.letGo();
    this.leftIncognito(this.shownId);
  }

  private live(): SessionScope | undefined {
    return this.shownId ? this.ctx.sessionHost.get(this.shownId) : undefined;
  }

  private pin(sessionId: string): void {
    if (sessionId === this.shownId || this.disposed) return;
    const left = this.shownId;
    this.letGo();
    this.shownId = sessionId;
    this.letGo = this.ctx.sessionHost.show(sessionId, { reading: this.reading });
    this.leftIncognito(left);
  }

  private leftIncognito(sessionId: string | null): void {
    if (sessionId && this.policy.opensLikeWindow) {
      this.ctx.sessionHost.endIncognitoIfLeft(sessionId);
    }
  }

  private openBlankChat(): SessionScope {
    const { sessionId } = this.ctx.doCreateSession(true, undefined, { unfocused: true });
    return this.ctx.sessionHost.get(sessionId)!;
  }

  private markOpened(sessionId: string): void {
    if (!this.policy.opensLikeWindow) return;
    this.ctx.sessionHost.markRead(sessionId);
    // The first opening of a run chat reads the run.
    if (markSessionOpened(sessionId)) {
      agentRunHub(this.ctx).ledger.noteOpened(sessionId, Date.now());
    }
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  private emitSoon(): void {
    queueMicrotask(() => this.emit());
  }
}

export function ownFocusCell(ctx: GuiRuntimeContext, policy: OwnFocusPolicy): OwnFocusCell {
  return new OwnFocus(ctx, policy);
}

/**
 * A phone's focus on the chat runtime or a code runtime. It starts on whatever the window
 * shows, then stays where the phone put it; unseen-completion marks are never touched, and
 * a conversation that went away falls back to the window's.
 */
export function phoneFocusCell(ctx: GuiRuntimeContext): OwnFocusCell {
  return ownFocusCell(ctx, {
    audience: "phone",
    unbound: "window",
    opensLikeWindow: false,
    assertMayOpen: (context, sessionId) => {
      if (context.isChatMode) assertChatListenerMayOpenSession(context, sessionId);
      else assertCodeListenerMayOpenSession(context, sessionId);
      assertPhoneSessionExists(context, sessionId);
    }
  });
}

/**
 * The focus of a local client that names its own view. It never starts on the window's
 * chat: an action it did not address must not land there.
 */
export function localViewFocusCell(ctx: GuiRuntimeContext): OwnFocusCell {
  return ownFocusCell(ctx, {
    audience: "host",
    unbound: "blank",
    opensLikeWindow: true,
    assertMayOpen: () => {}
  });
}
