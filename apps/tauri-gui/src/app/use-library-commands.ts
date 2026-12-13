/**
 * The Library listing's IO (the Library page, and a project home's Files tab):
 * runtime `listProjectArtifacts` (not session-scoped) for one chat project or
 * every project (the page), or a home's own,
 * reloaded when the runtime's `workspaceFilesRevision` moves; what a file
 * can do (Save to project, In context, Delete, the deleted store, adding files) is
 * `use-project-files-actions.ts`; opening an entry in the
 * Canvas — beside the displayed chat, or in its own chat (another project:
 * `openChatProject` with that chat first) — and "Go to chat". Returns the
 * page's props, so `App.tsx` only renders it.
 */

import type { Dispatch, SetStateAction } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import { shellCanvasOpened, type AppShellState } from "../application/app-shell-store.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import { isSharedChatProject } from "../application/session-move.js";
import { SHARED_CHAT_PROJECT_ID } from "../domain/new-chat-target.js";
import type { ArtifactPreviewLoader } from "../features/inspector/ArtifactPreview.js";
import type { LibraryPageProps } from "../features/library/LibraryPage.js";
import {
  libraryOpenPlan,
  projectArtifactsError,
  readProjectArtifacts,
  type LibraryEntry,
  type LibraryListing
} from "../features/library/library-model.js";
import { actionError } from "./use-inspector-commands.js";
import type { ProjectGrantActions } from "./project-grant-actions.js";
import { useProjectFilesActions } from "./use-project-files-actions.js";

export interface LibraryCommandsInput {
  chatStore: ChatStore;
  view: ShellChatView;
  /** Only while the page is on screen does it list (and reload). */
  active: boolean;
  /** The project a home lists; absent: the Library page, every project. */
  listedProjectId?: string | undefined;
  /** The chat project the Chat tab serves (null: the runtime's own). */
  activeProjectId: string | null;
  projects: readonly ChatProjectSummary[];
  setShell: Dispatch<SetStateAction<AppShellState>>;
  /** Same-project chat pick (the sidebar's path). */
  selectSession: (id: string) => Promise<void>;
  /** Serve another chat project in the Chat tab (the sidebar switcher's path). */
  openChatProject: (root: string, name: string) => void;
  /** The Canvas beside the displayed chat (`App.tsx` `openCanvasArtifact`). */
  openCanvas: (path: string) => void;
  /** System opener / reveal for files on disk (the inspector's). */
  openPath: (absolutePath: string) => void;
  revealPath?: ((absolutePath: string) => void) | undefined;
  revealLabel?: string | undefined;
  loader: ArtifactPreviewLoader | null;
  /** Back to the chat (`useChatDestination().leave`). */
  leave: () => void;
  /** The native picker and drop grants that add files to the listed project (a home). */
  grants?: ProjectGrantActions | undefined;
}

export type LibraryCommands = Omit<LibraryPageProps, "mode">;

export interface ChatFocusDeps {
  chatStore: ChatStore;
  activeProjectId: string | null;
  projects: readonly ChatProjectSummary[];
  selectSession: (id: string) => Promise<void>;
  openChatProject: (root: string, name: string) => void;
  leave: () => void;
}

/**
 * Show chat `sessionId` of chat project `projectId` in the Chat tab: the
 * sidebar's pick in the served project, else `openChatProject` with that chat
 * focused and the project switch that follows (the Library page's "Go to
 * chat" and the ⌘K palette). Resolves to an error message, null on success.
 */
export async function focusChatInProject(
  deps: ChatFocusDeps,
  sessionId: string,
  projectId: string
): Promise<string | null> {
  if (projectId === deps.activeProjectId) {
    deps.leave();
    await deps.selectSession(sessionId);
    return null;
  }
  const project = deps.projects.find((entry) => entry.id === projectId);
  if (!project?.workspaceRoot) return "The chat's project is not available.";
  // Focus that chat while serving its project; the Chat tab's own switch
  // that follows finds the focused chat in the project and keeps it.
  const outcome = await deps.chatStore.executeRaw("openChatProject", { projectId, sessionId });
  const failure = actionError(outcome, "The chat could not be opened.");
  if (failure !== null) return failure;
  deps.leave();
  deps.openChatProject(project.workspaceRoot, project.name);
  return null;
}

export function useLibraryCommands(input: LibraryCommandsInput): LibraryCommands {
  const { chatStore, view, active, activeProjectId } = input;
  const listedProjectId = input.listedProjectId;
  // The project chip the all-projects page narrows to; its deleted store is the one listed.
  const [chosenProjectId, setChosenProjectId] = useState<string | null>(null);
  const [listing, setListing] = useState<LibraryListing | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = view.connection === "ready";
  const filesRevision = view.stream.workspaceFilesRevision;
  const request = useRef(0);
  // Latest input for the callbacks (stable identities for the page).
  const latest = useRef(input);
  latest.current = input;

  const load = useCallback(async (): Promise<void> => {
    const id = ++request.current;
    setLoading(true);
    const outcome = await chatStore.executeRaw("listProjectArtifacts", {
      scope: listedProjectId ? "project" : "all",
      ...(listedProjectId ? { projectId: listedProjectId } : {})
    });
    if (id !== request.current) return;
    setLoading(false);
    const result = outcome.kind === "ok" ? outcome.result : null;
    const read = readProjectArtifacts(result);
    if (read) {
      setListing(read);
      setError(null);
    } else {
      setError(outcome.kind === "ok" ? projectArtifactsError(result) : outcome.message);
    }
  }, [chatStore, listedProjectId]);

  // A different project is a different listing: start quiet.
  useEffect(() => {
    setListing(null);
    setError(null);
    setChosenProjectId(null);
  }, [listedProjectId]);

  useEffect(() => {
    if (!active || !ready) return;
    void load();
  }, [active, ready, load, filesRevision]);

  const context = { displayedSessionId: view.focusedSessionId, activeProjectId };

  const goToChat = useCallback(async (sessionId: string, projectId: string): Promise<boolean> => {
    const failure = await focusChatInProject(latest.current, sessionId, projectId);
    if (failure) setError(failure);
    return failure === null;
  }, []);

  const onOpen = useCallback(
    (entry: LibraryEntry): void => {
      const current = latest.current;
      const entries = listing?.entries ?? [];
      const plan = libraryOpenPlan(entry, entries, {
        displayedSessionId: current.view.focusedSessionId,
        activeProjectId: current.activeProjectId
      });
      if (plan.kind === "canvas") {
        current.leave();
        current.openCanvas(entry.path);
        return;
      }
      if (plan.kind === "system") {
        current.openPath(entry.absolutePath);
        return;
      }
      // Pin the Canvas on that chat first: it shows once the chat is focused.
      current.setShell((prev) => shellCanvasOpened(prev, plan.sessionId, entry.path));
      void goToChat(plan.sessionId, plan.projectId);
    },
    [listing, goToChat]
  );

  const sharedProjectIds = useMemo(
    () =>
      new Set([
        SHARED_CHAT_PROJECT_ID,
        ...input.projects.filter(isSharedChatProject).map((project) => project.id)
      ]),
    [input.projects]
  );
  const appearance = useMemo(
    () =>
      new Map(
        input.projects.map((project) => [project.id, { icon: project.icon, color: project.color }])
      ),
    [input.projects]
  );
  const projectIds = listing?.projects.map((project) => project.id).join(",") ?? "";
  const files = useProjectFilesActions({
    chatStore,
    projectId: listedProjectId ?? chosenProjectId,
    mergeProjectIds: listedProjectId ? [listedProjectId] : projectIds ? projectIds.split(",") : [],
    active,
    ready,
    filesRevision,
    reload: load,
    grants: input.grants
  });

  return {
    listing,
    loading,
    error,
    onRetry: () => void load(),
    context,
    sharedProjectIds,
    loader: input.loader,
    onOpen,
    onGoToChat: (entry) => {
      if (entry.sessionId) void goToChat(entry.sessionId, entry.projectId);
    },
    files,
    projectFilter: listedProjectId
      ? undefined
      : { selected: chosenProjectId, onSelect: setChosenProjectId, appearance },
    onReveal: input.revealPath,
    revealLabel: input.revealLabel
  };
}
