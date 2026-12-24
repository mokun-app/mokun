// ── Which conversation a client view shows ─────────────────────────────────
// The Mac window's focus is the host's (`SessionHost.focus`). A phone attached to the
// chat runtime or a code runtime shows a conversation of its own: its switch must never
// move the window, so its IPC listener reads a private cell instead. Everything a client
// action reads "the focused chat" from goes through one cell.
import {
  assertChatListenerMayOpenSession,
  assertCodeListenerMayOpenSession,
  assertPhoneSessionExists
} from "./companion-session-route.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { saveSessionScope } from "./session-persist.js";
import { openSessionScope } from "./session-lifecycle.js";
import { projectOf } from "./project-context.js";
import type { SessionScope } from "./session-scope.js";
import type { ProjectContext } from "./project-context.js";

/** `host`: the Mac window's view. `phone`: a companion listener's own view. */
export type FocusAudience = "host" | "phone";

export interface FocusCell {
  readonly audience: FocusAudience;
  focused(): SessionScope;
  hasFocus(): boolean;
  /** The shown conversation's id, store, controller and checkpoints, read at call time. */
  sessionId(): string;
  store(): SessionScope["store"];
  controller(): SessionScope["controller"];
  checkpointManager(): SessionScope["checkpointManager"];
  /** Show a conversation in this view (opens it when it is not live). */
  switchTo(sessionId: string): void;
  onChange(listener: () => void): () => void;
  /** Throws when this view must not show the conversation. */
  assertMayOpen(sessionId: string): void;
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
    audience: "host",
    focused: () => ctx.sessionHost.focused,
    hasFocus: () => ctx.sessionHost.hasFocus(),
    // The runtime context's views of the focused scope (`installFocusedSessionView`).
    sessionId: () => ctx.sessionId,
    store: () => ctx.store,
    controller: () => ctx.agentController,
    checkpointManager: () => ctx.checkpointManager,
    switchTo: (sessionId) => ctx.doSwitchSession(sessionId),
    onChange: (listener) => ctx.sessionHost.onFocusChange(() => listener()),
    // The window opens whatever its runtime lists.
    assertMayOpen: () => {}
  };
}

/**
 * A phone's own focus on the chat runtime or a code runtime. It starts on whatever the window shows, then
 * stays where the phone put it: the conversation is held live while shown (the host
 * releases an idle unfocused one), the window's focus, "last chat" setting and
 * unseen-completion marks are never touched, and a conversation that went away falls
 * back to the window's.
 */
export function phoneFocusCell(ctx: GuiRuntimeContext): FocusCell {
  let shownId: string | null = null;
  let letGo: () => void = () => {};
  const listeners = new Set<() => void>();

  const pin = (sessionId: string): void => {
    if (sessionId === shownId) return;
    letGo();
    shownId = sessionId;
    letGo = ctx.sessionHost.hold(sessionId);
  };
  const emit = (): void => {
    for (const listener of listeners) listener();
  };

  const focused = (): SessionScope => {
    const live = shownId ? ctx.sessionHost.get(shownId) : undefined;
    if (live) return live;
    const fallback = ctx.sessionHost.focused;
    const lost = shownId !== null;
    pin(fallback.sessionId);
    // A view bound to the scope that went away rebinds on the next tick.
    if (lost) queueMicrotask(emit);
    return fallback;
  };

  return {
    audience: "phone",
    focused,
    hasFocus: () => ctx.sessionHost.hasFocus(),
    sessionId: () => focused().sessionId,
    store: () => focused().store,
    controller: () => focused().controller,
    checkpointManager: () => focused().checkpointManager,
    switchTo: (sessionId) => {
      const previous = focused();
      if (previous.sessionId === sessionId) return;
      if (previous.dirty) saveSessionScope(ctx, previous);
      pin(openSessionScope(ctx, sessionId).sessionId);
      emit();
    },
    onChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    assertMayOpen: (sessionId) => {
      if (ctx.isChatMode) assertChatListenerMayOpenSession(ctx, sessionId);
      else assertCodeListenerMayOpenSession(ctx, sessionId);
      assertPhoneSessionExists(ctx, sessionId);
    }
  };
}
