/**
 * What the main content area shows — the tab plus the project, workspace or
 * page it shows (Swift `ShellSurfaceIdentity.resolve`, ShellChrome.swift). A
 * new key is a new surface and gets `SurfaceTransition`'s entrance. Never a
 * session or transcript fact: switching chats, a new message or a streaming
 * token keeps the key, so the transcript never re-animates.
 */

import type { ClientSurface } from "../../application/design-shell.js";

export interface SurfaceTransitionFacts {
  surface: ClientSurface;
  /** Code tab: the open repository. */
  codeWorkspaceRoot: string | null;
  /** Chat tab: the chat project the sidebar picked. */
  chatProjectRoot: string | null;
  /** Design tab: the open design project; null = its start page. */
  designProjectId: string | null;
  /** A full page shown in place of the tab's content (Projects, Library); null = the tab itself. */
  page?: string | null;
}

/** Each tab reads only its own scope, so another tab's fact never counts as a switch. */
export function surfaceTransitionKey(facts: SurfaceTransitionFacts): string {
  const scope =
    facts.surface === "code"
      ? ["workspace", facts.codeWorkspaceRoot]
      : facts.surface === "chat"
        ? ["chatProject", facts.chatProjectRoot]
        : facts.designProjectId
          ? ["designProject", facts.designProjectId]
          : ["designOverview", null];
  return JSON.stringify([facts.surface, ...scope, facts.page ?? null]);
}
