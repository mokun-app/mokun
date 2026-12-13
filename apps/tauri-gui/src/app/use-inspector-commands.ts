/**
 * Inspector container orchestration: catalog/selection state (the chat
 * session listing `listChatFiles` + transcript references), project-library
 * promote/remove, the git state of the Changes slot (`use-git-changes.ts`), the terminal / background-task shell lane,
 * and the workspace file IO port
 * (`workspace-file-io.ts`). Layout stays in `App.tsx`; pure transitions stay
 * in `inspector-store.ts` / `artifact-catalog.ts`.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MokunSurfaceMode, ExecuteOutcome } from "@mokun/runtime/ipc/browser";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import { isRecord } from "../domain/is-record.js";
import {
  INITIAL_INSPECTOR,
  artifactSeenBaselineReset,
  artifactSelected,
  artifactsCataloged,
  artifactsSeen,
  gitFileSelected,
  panelSelected,
  persistInspectorPanel,
  readPersistedInspectorPanel,
  subAgentSelected,
  type InspectorState
} from "../application/inspector-store.js";
import type { InspectorPanel } from "../application/inspector-slots.js";
import {
  chatFilesForSession,
  chatFilesListed,
  transcriptArtifacts,
  uploadArtifacts,
  type ChatFileRoots,
  type ChatFilesListing
} from "../application/artifact-catalog.js";
import { createWorkspaceFileIO, type WorkspaceFileIO } from "./workspace-file-io.js";
import { readOfficePreview, type OfficePreviewView } from "../domain/office-preview.js";
import { readTablePreviewResult, type TablePreviewView } from "../domain/table-preview.js";
import { readFileChangeResult, type FileChangeView } from "../domain/file-change.js";
import { readMediaTranscriptResult, type MediaTranscriptView } from "../domain/media-transcript.js";
import { readBackgroundTaskList, type BackgroundTaskItem } from "../domain/background-task.js";
import { uiText } from "../i18n/ui-text.js";
import type { TerminalTaskApi } from "../features/inspector/TerminalPanel.js";
import { useGitChanges } from "./use-git-changes.js";

type PanelCommands = Pick<InspectorCommands, "selectPanel" | "selectSubAgent" | "openSubAgent">;

/** Tab and Agents-tab selection: pure state moves plus the persisted tab. */
function panelCommands(
  setInspector: (update: (prev: InspectorState) => InspectorState) => void
): PanelCommands {
  return {
    selectPanel: (panel) => {
      persistInspectorPanel(panel);
      setInspector((prev) => panelSelected(prev, panel));
    },
    selectSubAgent: (agentId) => setInspector((prev) => subAgentSelected(prev, agentId)),
    openSubAgent: (agentId) => {
      persistInspectorPanel("agents");
      setInspector((prev) => panelSelected(subAgentSelected(prev, agentId), "agents"));
    }
  };
}

export interface InspectorCommands {
  inspector: InspectorState;
  /** Non-silent Changes load in flight (Swift `isLoading` — not set by the 4s poll). */
  gitLoading: boolean;
  selectPanel: (panel: InspectorPanel) => void;
  /** Drills the Agents tab into an agent (null: back to the list). */
  selectSubAgent: (agentId: string | null) => void;
  /** Shows an agent in the Sub-Agents tab. */
  openSubAgent: (agentId: string) => void;
  /** Selects (null: clears) the artifact — the chat Overview drills into the selection. */
  selectArtifact: (path: string | null) => void;
  /** The chat Overview is on screen: clears the unread dot. */
  markArtifactsSeen: () => void;
  /** Copies a session artifact into the project library, then reloads the listing. */
  promoteArtifact: (path: string) => Promise<void>;
  /** Removes a `library/…` entry (the UI confirms first), then reloads the listing. */
  removeLibraryEntry: (path: string) => Promise<void>;
  /** The runtime's rendered first pages of a Word / Excel / PowerPoint file. */
  renderDocumentPages: (path: string, pages?: readonly number[]) => Promise<OfficePreviewView>;
  readTablePreview: (path: string) => Promise<TablePreviewView>;
  fileChangePreview: (path: string) => Promise<FileChangeView>;
  readMediaTranscript: (path: string) => Promise<MediaTranscriptView>;
  selectGitFile: (id: string | null) => void;
  loadGitChanges: (options?: { silent?: boolean }) => Promise<void>;
  discardFile: (path: string, isUntracked: boolean) => Promise<void>;
  discardHunk: (path: string, patchBody: string) => Promise<void>;
  /** The terminal lane (one login shell per tab) plus the background-task panel's list / kill. */
  shellTaskApi: TerminalTaskApi & {
    /** Every shell task of this workspace (running + settled), newest first; null when the call failed. */
    list(): Promise<BackgroundTaskItem[] | null>;
  };
  /** Workspace file IO for the explorer, editor and Quick Open (`workspace-file-io.ts`). */
  editorFileIO: WorkspaceFileIO;
  /** The focused chat's session + library roots (chat surface, once listed). */
  chatFileRoots: ChatFileRoots | null;
}

/** Coalesces listing reloads while a turn streams messages. */
const CHAT_FILES_RELOAD_MS = 250;

/** The error of a `{ success, error }` action, null on success (inspector + Library page). */
export function actionError(outcome: ExecuteOutcome, fallback: string): string | null {
  if (outcome.kind !== "ok") return outcome.message;
  const result = outcome.result;
  if (isRecord(result) && result.success === true) return null;
  return isRecord(result) && typeof result.error === "string" && result.error.length > 0
    ? result.error
    : fallback;
}

export function useInspectorCommands(
  chatStore: ChatStore,
  view: ShellChatView,
  surface: MokunSurfaceMode
): InspectorCommands {
  const [inspector, setInspector] = useState<InspectorState>(() => ({
    ...INITIAL_INSPECTOR,
    activePanel: readPersistedInspectorPanel()
  }));
  const ready = view.connection === "ready";
  const focusedSessionId = view.focusedSessionId;
  const messages = view.stream.messages;
  const filesRevision = view.stream.workspaceFilesRevision;

  // Chat session listing (`listChatFiles`): reloaded when the session, the
  // transcript or the project's files change. Every response is checked
  // against the request sequence and the focused chat, so a slow answer
  // never lands in another chat.
  const [chatFiles, setChatFiles] = useState<ChatFilesListing | null>(null);
  const focusedSession = useRef(focusedSessionId);
  focusedSession.current = focusedSessionId;
  const listRequest = useRef(0);
  const loadChatFiles = useCallback(
    async (sessionId: string): Promise<void> => {
      const request = ++listRequest.current;
      const outcome = await chatStore.executeRaw("listChatFiles", { sessionId });
      if (request !== listRequest.current) return;
      const result =
        outcome.kind === "ok" ? outcome.result : { success: false, error: outcome.message };
      setChatFiles((prev) => chatFilesListed(prev, sessionId, focusedSession.current, result));
    },
    [chatStore]
  );
  const isChat = surface === "chat";
  useEffect(() => {
    if (!ready || !isChat || focusedSessionId === null) return;
    const timer = window.setTimeout(() => {
      void loadChatFiles(focusedSessionId);
    }, CHAT_FILES_RELOAD_MS);
    return () => window.clearTimeout(timer);
  }, [ready, isChat, focusedSessionId, messages, filesRevision, loadChatFiles]);

  // The catalog merges the session listing with transcript references and
  // upload attachments (Swift `ArtifactCatalog.collect`); absolute paths
  // inside the listing's roots map to refs. `artifactsCataloged` no-ops on
  // identical content. A different session starts a fresh unread baseline,
  // formed once its chat listing has settled.
  const catalogSession = useRef(focusedSessionId);
  useEffect(() => {
    const sessionChanged = catalogSession.current !== focusedSessionId;
    catalogSession.current = focusedSessionId;
    const listing = isChat ? chatFilesForSession(chatFiles, focusedSessionId) : null;
    const roots = listing?.roots ?? null;
    setInspector((prev) =>
      artifactsCataloged(
        sessionChanged ? artifactSeenBaselineReset(prev) : prev,
        listing?.entries ?? [],
        transcriptArtifacts(messages, roots),
        uploadArtifacts(messages, roots),
        { baseline: !isChat || listing !== null }
      )
    );
  }, [messages, focusedSessionId, chatFiles, isChat]);

  const runLibraryAction = useCallback(
    async (method: string, path: string, fallback: string): Promise<void> => {
      const sessionId = focusedSession.current;
      if (sessionId === null) return;
      const error = actionError(await chatStore.executeRaw(method, { sessionId, path }), fallback);
      if (error !== null) console.error(`[inspector] ${method} ${path}: ${error}`);
      await loadChatFiles(sessionId);
    },
    [chatStore, loadChatFiles]
  );
  const promoteArtifact = useCallback(
    (path: string) => runLibraryAction("promoteChatArtifact", path, uiText("app.errors.promote")),
    [runLibraryAction]
  );
  const removeLibraryEntry = useCallback(
    (path: string) => runLibraryAction("removeChatLibraryEntry", path, uiText("app.errors.remove")),
    [runLibraryAction]
  );

  const { gitLoading, loadGitChanges, discardFile, discardHunk } = useGitChanges(
    chatStore,
    view,
    surface,
    inspector,
    setInspector
  );

  const shellTaskApi = useMemo<InspectorCommands["shellTaskApi"]>(
    () => ({
      start: async (size) => {
        const outcome = await chatStore.executeRaw("startInspectorShellTask", size);
        const result = outcome.kind === "ok" ? outcome.result : null;
        if (!isRecord(result) || result.success !== true || typeof result.taskId !== "string") {
          throw new Error(
            (isRecord(result) && typeof result.error === "string" && result.error) ||
              (outcome.kind === "ok" ? uiText("app.errors.taskStart") : outcome.message)
          );
        }
        return { taskId: result.taskId };
      },
      read: async (taskId, offset, waitMs) => {
        const outcome = await chatStore.executeRaw("readInspectorShellTask", {
          taskId,
          offset,
          waitMs
        });
        const result = outcome.kind === "ok" ? outcome.result : null;
        if (!isRecord(result) || result.success !== true) {
          throw new Error(
            (isRecord(result) && typeof result.error === "string" && result.error) ||
              (outcome.kind === "ok" ? uiText("app.errors.taskRead") : outcome.message)
          );
        }
        return {
          status: typeof result.status === "string" ? result.status : "error",
          output: typeof result.output === "string" ? result.output : "",
          exitCode: typeof result.exitCode === "number" ? result.exitCode : null,
          ...(typeof result.nextOffset === "number" ? { nextOffset: result.nextOffset } : {})
        };
      },
      // Raw key input: the runtime adds no newline.
      write: async (taskId, input) => {
        const outcome = await chatStore.executeRaw("writeInspectorShellTask", { taskId, input });
        return outcome.kind === "ok" && isRecord(outcome.result) && outcome.result.success === true;
      },
      kill: async (taskId) => {
        const outcome = await chatStore.executeRaw("killInspectorShellTask", { taskId });
        const result = outcome.kind === "ok" ? outcome.result : null;
        if (!isRecord(result) || result.success !== true) {
          throw new Error(
            (isRecord(result) && typeof result.error === "string" && result.error) ||
              (outcome.kind === "ok" ? uiText("app.errors.kill") : outcome.message)
          );
        }
      },
      // The shell may have exited meanwhile; the terminal does not care.
      resize: async (taskId, cols, rows) => {
        await chatStore.executeRaw("resizeInspectorShellTask", { taskId, cols, rows });
      },
      list: async () => {
        const outcome = await chatStore.executeRaw("listInspectorShellTasks", {});
        return readBackgroundTaskList(outcome.kind === "ok" ? outcome.result : null);
      }
    }),
    [chatStore]
  );

  const editorFileIO = useMemo(() => createWorkspaceFileIO(chatStore), [chatStore]);
  const markArtifactsSeen = useCallback(() => setInspector((prev) => artifactsSeen(prev)), []);

  // Office files and PDFs as page images (`renderDocumentPreview`); the
  // inspector shows the first pages, the Canvas pages through the rest.
  const renderDocumentPages = useCallback(
    async (path: string, pages: readonly number[] = [1, 2, 3]): Promise<OfficePreviewView> => {
      const sessionId = focusedSession.current;
      const outcome = await chatStore.executeRaw("renderDocumentPreview", {
        path,
        ...(sessionId ? { sessionId } : {}),
        images: [...pages]
      });
      return outcome.kind === "ok"
        ? readOfficePreview(outcome.result)
        : { kind: "error", message: outcome.message };
    },
    [chatStore]
  );

  // Canvas media view transcript (`readMediaTranscript`, cache only).
  const readMediaTranscript = useCallback(
    async (path: string): Promise<MediaTranscriptView> => {
      const sessionId = focusedSession.current;
      const outcome = await chatStore.executeRaw("readMediaTranscript", {
        path,
        ...(sessionId ? { sessionId } : {})
      });
      return outcome.kind === "ok"
        ? readMediaTranscriptResult(outcome.result)
        : { kind: "error", message: outcome.message };
    },
    [chatStore]
  );

  // Canvas "What changed" (`fileChangePreview`): the runtime diffs, we render.
  const fileChangePreview = useCallback(
    async (path: string): Promise<FileChangeView> => {
      const sessionId = focusedSession.current;
      const outcome = await chatStore.executeRaw("fileChangePreview", {
        path,
        ...(sessionId ? { sessionId } : {})
      });
      return outcome.kind === "ok"
        ? readFileChangeResult(outcome.result)
        : { kind: "error", message: outcome.message };
    },
    [chatStore]
  );

  // CSV / spreadsheets as tables for the Canvas (`readTablePreview`).
  const readTablePreview = useCallback(
    async (path: string): Promise<TablePreviewView> => {
      const sessionId = focusedSession.current;
      const outcome = await chatStore.executeRaw("readTablePreview", {
        path,
        ...(sessionId ? { sessionId } : {})
      });
      return outcome.kind === "ok"
        ? readTablePreviewResult(outcome.result)
        : { kind: "error", message: outcome.message };
    },
    [chatStore]
  );

  return {
    inspector,
    gitLoading,
    ...panelCommands(setInspector),
    selectArtifact: (path) => setInspector((prev) => artifactSelected(prev, path)),
    markArtifactsSeen,
    promoteArtifact,
    removeLibraryEntry,
    renderDocumentPages,
    readTablePreview,
    fileChangePreview,
    readMediaTranscript,
    selectGitFile: (id) => setInspector((prev) => gitFileSelected(prev, id)),
    loadGitChanges,
    discardFile,
    discardHunk,
    shellTaskApi,
    editorFileIO,
    chatFileRoots: isChat ? (chatFilesForSession(chatFiles, focusedSessionId)?.roots ?? null) : null
  };
}
