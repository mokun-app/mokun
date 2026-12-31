/** A turn's changes in the companion slot: which chat has them open. */

import type { AppShellState } from "./app-shell-store.js";

/** They belong to one chat and stand in front of every other surface of the slot. */
export function shellChangesOpen(state: AppShellState): boolean {
  return (
    !state.designTab && state.changesChat !== null && state.changesChat === state.canvasSessionId
  );
}

export function shellChangesOpened(state: AppShellState, sessionId: string | null): AppShellState {
  if (sessionId === null) return state;
  return { ...state, changesChat: sessionId, companionFocus: "companion" };
}

export function shellChangesClosed(state: AppShellState): AppShellState {
  return state.changesChat === null ? state : { ...state, changesChat: null };
}

/** The browser is open and nothing covers it (the changes column does). */
export function shellBrowserShown(state: AppShellState): boolean {
  return state.browserOpen && !shellChangesOpen(state);
}
