/**
 * The one place a conversation's end is announced inside the runtime process.
 * A module that keeps state keyed by session id registers its release here
 * once; the host calls `endSessionState` when the conversation is deleted or
 * the runtime shuts it down, so no per-session map has to be found and
 * cleared by hand.
 */

import { noteSuppressedError } from "./unknown-error.js";

type SessionEndHook = (sessionId: string) => void;

const hooks = new Set<SessionEndHook>();

/** Registers a release for session-keyed state; the returned function withdraws it. */
export function onSessionEnd(hook: SessionEndHook): () => void {
  hooks.add(hook);
  return () => {
    hooks.delete(hook);
  };
}

/** Runs every registered release for `sessionId`; one failing hook never skips the rest. */
export function endSessionState(sessionId: string): void {
  for (const hook of [...hooks]) {
    try {
      hook(sessionId);
    } catch (error) {
      noteSuppressedError("session-end.hook", error, "best-effort");
    }
  }
}
