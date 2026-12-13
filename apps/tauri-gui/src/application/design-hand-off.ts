/**
 * Hand-off of a design and the other direction, "Open in Design" (pure).
 * A design goes to a chat project (a copy in its library, with provenance) or
 * to a code project (Continue in Code, `use-design-handoff.tsx`); a chat page
 * or an HTML page of the code workspace offers a design seeded with it. The
 * runtime owns the copy, the origin and the duplicate check; these read what it
 * served and decide what the dialog offers.
 */

import type { ChatProjectSummary } from "./session-store.js";
import { isRecord } from "../domain/is-record.js";
import { shellCanvasOpened, type AppShellState } from "./app-shell-store.js";
import { shellChatProjectOpened } from "./design-shell.js";

/** One chat project a design can be handed to. */
export interface HandOffChatTarget {
  project: ChatProjectSummary;
  /** The chat project the design was started from. */
  isOrigin: boolean;
}

function pinnedThenRecent(projects: readonly ChatProjectSummary[]): ChatProjectSummary[] {
  return projects
    .map((project, order) => ({ project, order }))
    .sort(
      (a, b) =>
        Number(b.project.pinned === true) - Number(a.project.pinned === true) ||
        (b.project.updatedAt ?? 0) - (a.project.updatedAt ?? 0) ||
        a.order - b.order
    )
    .map(({ project }) => project);
}

/**
 * Chat projects that are not designs, the origin first, the rest pinned then
 * recent. The shared chat space is one of them: it is a chat project too.
 */
export function handOffChatTargets(
  projects: readonly ChatProjectSummary[],
  design: ChatProjectSummary
): HandOffChatTarget[] {
  const originId = design.design?.origin?.projectId;
  const candidates = pinnedThenRecent(
    projects.filter((project) => project.design === undefined && project.id !== design.id)
  );
  const origin = candidates.filter((project) => project.id === originId);
  return [...origin, ...candidates.filter((project) => project.id !== originId)].map((project) => ({
    project,
    isOrigin: project.id === originId
  }));
}

/** The origin; else the chat project the Chat tab shows; else the first. */
export function handOffPreselection(
  targets: readonly HandOffChatTarget[],
  activeProjectRoot: string | null | undefined
): string | null {
  return (
    targets.find((target) => target.isOrigin)?.project.id ??
    targets.find(
      (target) => activeProjectRoot && target.project.workspaceRoot === activeProjectRoot
    )?.project.id ??
    targets[0]?.project.id ??
    null
  );
}

/**
 * What `handOffDesignToChatProject` answered: the library path and the copy's
 * first page (`openRef`, a ref every chat of the project resolves), or the refusal.
 */
export type HandOffOutcome =
  | { success: true; path: string; openRef?: string }
  | { success: false; error: string };

export function readHandOffOutcome(result: unknown, fallback: string): HandOffOutcome {
  if (isRecord(result) && result.success === true && typeof result.path === "string") {
    const openRef =
      typeof result.openRef === "string" && result.openRef.length > 0 ? result.openRef : undefined;
    return { success: true, path: result.path, ...(openRef ? { openRef } : {}) };
  }
  return {
    success: false,
    error:
      isRecord(result) && typeof result.error === "string" && result.error ? result.error : fallback
  };
}

/**
 * The Chat tab on the handed-off project with the copy's page open in the
 * Canvas of `sessionId`, a chat of that project (the Library's "Open in
 * Canvas" pins the same way: the ref resolves through any chat).
 */
export function shellHandOffPageShown(
  state: AppShellState,
  project: Pick<ChatProjectSummary, "workspaceRoot">,
  projects: ReadonlyArray<Pick<ChatProjectSummary, "workspaceRoot" | "design">>,
  page: { sessionId: string; ref: string }
): AppShellState {
  return shellCanvasOpened(
    shellChatProjectOpened(state, project.workspaceRoot, projects),
    page.sessionId,
    page.ref
  );
}
