/**
 * The Chat tab's hand-opened inspector of a conversation with nothing to show. Opening it returns the
 * policy to "auto" and shows the column for that conversation only: the peek is transient (never
 * persisted), so an empty chat does not leave "shown" behind, and another conversation starts closed
 * again. Closing by hand writes "hidden" and ends the peek.
 */

import { shellCompanion, type AppShellState } from "./app-shell-store.js";

/** The conversation (`focusedSessionId`, "" while a new chat has none yet) that was opened by hand; null = no peek. */
export type InspectorPeek = string | null;

/** A hand-open is a peek in the Chat tab under its own policy, not under Settings' "always" and not in Design. */
export function inspectorOpensAsPeek(
  shell: Pick<AppShellState, "surface" | "designTab" | "inspectorMode">
): boolean {
  return shell.surface === "chat" && !shell.designTab && shell.inspectorMode !== "shown";
}

/** The peek holds for this conversation; a new chat's peek also covers the session it receives. */
export function inspectorPeekShows(peek: InspectorPeek, conversation: string): boolean {
  return peek !== null && (peek === conversation || peek === "");
}

/** Another conversation ends the peek; a new chat's peek follows its first session. */
export function inspectorPeekSettled(peek: InspectorPeek, conversation: string): InspectorPeek {
  if (peek === null || peek === conversation) return peek;
  return peek === "" ? conversation : null;
}

/**
 * The shell as the layout sees it while the peek holds: the inspector shown, and kept beside an open
 * companion like the user's own "shown" would be. The stored policy is untouched.
 */
export function withInspectorPeek(shell: AppShellState, peeking: boolean): AppShellState {
  if (!peeking || shell.inspectorMode !== "auto") return shell;
  const companion = shellCompanion(shell);
  return {
    ...shell,
    inspectorMode: "shown",
    inspectorKeptBeside: companion === "none" ? null : companion
  };
}
