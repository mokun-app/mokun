import {
  EMPTY_SESSION_PINS,
  loadSession,
  normalizeSessionPins,
  saveSession,
  writeScopeRecord,
  type SessionComposerPins
} from "@mokun/runtime";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import type { SessionScope } from "./session-scope.js";
import { chatProjectRootFor } from "./session-worktree-wiring.js";

type PinnedScope = Pick<SessionScope, "sessionId" | "pins">;

/** Pins from the session record, else the ones an unsaved chat had, else none. */
export function restoreSessionPinsFromRecord(
  ctx: GuiRuntimeContext,
  scope: PinnedScope,
  session: { chatMcpServers?: string[] } | null | undefined
): void {
  if (session) {
    scope.pins = normalizeSessionPins(session);
    return;
  }
  const unsaved = ctx.unsavedSessions.peek(scope.sessionId)?.pins;
  scope.pins = unsaved ? normalizeSessionPins(unsaved) : { ...EMPTY_SESSION_PINS };
}

export function patchLiveSessionPins(
  ctx: GuiRuntimeContext,
  scope: SessionScope,
  input: { chatMcpServers?: string[] }
): SessionComposerPins {
  const merged = normalizeSessionPins({
    chatMcpServers: input.chatMcpServers ?? scope.pins.chatMcpServers
  });
  scope.pins = merged;
  persistLiveSessionPinsIfSaved(ctx, scope);
  return merged;
}

function persistLiveSessionPinsIfSaved(ctx: GuiRuntimeContext, scope: SessionScope): void {
  const existing = loadSession(scope.sessionId);
  if (!existing) return;
  writeScopeRecord(scope, () =>
    saveSession(
      scope.sessionId,
      {
        messages: existing.messages,
        chatMcpServers: scope.pins.chatMcpServers
      },
      ctx.settings,
      chatProjectRootFor(ctx, scope)
    )
  );
}
