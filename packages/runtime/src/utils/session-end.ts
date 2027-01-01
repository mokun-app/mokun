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
const runtimeEndHooks = new Set<() => void>();

/** Registers a release for session-keyed state; the returned function withdraws it. */
export function onSessionEnd(hook: SessionEndHook): () => void {
  hooks.add(hook);
  return () => {
    hooks.delete(hook);
  };
}

/** Runs every registered release for `sessionId`; one failing hook never skips the rest. */
export function endSessionState(sessionId: string): void {
  runEach([...hooks].map((hook) => () => hook(sessionId)));
}

/** Registers a release for what outlived its conversation's time in memory; it runs when the process ends. */
export function onRuntimeEnd(hook: () => void): void {
  runtimeEndHooks.add(hook);
}

/** Runs every registered release once the process has stopped its commands. */
export function endRuntimeState(): void {
  runEach([...runtimeEndHooks]);
}

function runEach(releases: ReadonlyArray<() => void>): void {
  for (const release of releases) {
    try {
      release();
    } catch (error) {
      noteSuppressedError("session-end.hook", error, "best-effort");
    }
  }
}
