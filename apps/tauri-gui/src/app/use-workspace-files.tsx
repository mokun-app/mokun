/**
 * Workspace file navigation wiring shared by the explorer (inspector Files
 * tab), the workspace editor and the Quick Open palette: open requests
 * (preview vs pinned), the active editor path the explorer highlights,
 * reveal-in-explorer requests, explorer rename/delete events for the tabs,
 * and the in-memory recently-opened list. Extracted so `App.tsx` only wires
 * the three views together. Opening a file shows the editor companion beside
 * the chat (`shellEditorSet`); `App.tsx` keeps the editor mounted (hidden)
 * while it is not the companion, so tabs and unsaved buffers survive.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from "react";
import { chatFilesRoot } from "../domain/chat-roots.js";
import { createWorkspaceFileEvents } from "../domain/workspace-file-events.js";
import { QuickOpen } from "../features/editor/QuickOpen.js";
import type { EditorOpenRequest } from "../features/editor/WorkspaceEditor.js";
import type { EditorLineReveal } from "../features/editor/editor-file-io.js";
import { pushRecent, removeRecent, renameRecent } from "../features/editor/quick-open.js";
import { FILE_MENTION_LIMIT } from "../features/chat/use-file-mention.js";
import { openManagedPath, openProjectFile } from "../infrastructure/tauri/desktop-bridge.js";
import { shellEditorSet, type AppShellState } from "../application/app-shell-store.js";
import type { ShellChatView } from "../application/chat-store.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import type { InspectorCommands } from "./use-inspector-commands.js";

export interface RevealRequest {
  path: string;
  nonce: number;
}

/** A modal (dialog / alert) owns the keyboard — global palettes stay closed. */
function modalOpen(): boolean {
  return typeof document !== "undefined" && document.querySelector('[aria-modal="true"]') !== null;
}

/**
 * The folder the editor shows: the one the chat works in, or the project's own
 * for a file the project home opened, whatever copy the chat behind it has.
 */
function useEditorFolder(view: ShellChatView, fileIO: InspectorCommands["editorFileIO"]) {
  const chatRoot = chatFilesRoot(view.stream);
  const [ofProject, setOfProject] = useState(false);
  useEffect(() => setOfProject(false), [chatRoot]);
  const editorIO = useMemo(
    () => (ofProject ? fileIO.forRoot("workspace") : fileIO),
    [fileIO, ofProject]
  );
  const workspaceRoot = ofProject ? view.stream.workspaceRoot : chatRoot;
  return { chatRoot, workspaceRoot, editorIO, setOfProject };
}

/** Quick Open's recent paths in the shown folder; they follow a rename and forget a deleted file. */
function useRecentFiles(
  root: string | null,
  fileEvents: ReturnType<typeof createWorkspaceFileEvents>
) {
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => setRecent([]), [root]);
  useEffect(
    () =>
      fileEvents.subscribe((event) => {
        if (event.kind === "renamed") setRecent((prev) => renameRecent(prev, event.from, event.to));
        else if (event.kind === "deleted") setRecent((prev) => removeRecent(prev, event.path));
      }),
    [fileEvents]
  );
  return [recent, setRecent] as const;
}

export function useWorkspaceFiles(
  theme: ThemeMode,
  view: ShellChatView,
  inspectorCommands: Pick<InspectorCommands, "editorFileIO" | "selectPanel">,
  setShell: (update: (prev: AppShellState) => AppShellState) => void
) {
  const fileIO = inspectorCommands.editorFileIO;
  const { workspaceFilesRevision: filesRevision } = view.stream;
  const { chatRoot, workspaceRoot, editorIO, setOfProject } = useEditorFolder(view, fileIO);
  // Latest callbacks without re-creating the stable openers each render.
  const selectPanel = useRef(inspectorCommands.selectPanel);
  selectPanel.current = inspectorCommands.selectPanel;
  const showEditor = useCallback(() => setShell((prev) => shellEditorSet(prev, true)), [setShell]);
  const hideEditor = useCallback(() => setShell((prev) => shellEditorSet(prev, false)), [setShell]);
  const showExplorer = useCallback(() => selectPanel.current("folder"), []);
  const nonce = useRef(0);
  const [openRequest, setOpenRequest] = useState<EditorOpenRequest | null>(null);
  const [activeEditorPath, setActiveEditorPath] = useState<string | null>(null);
  const [revealRequest, setRevealRequest] = useState<RevealRequest | null>(null);
  const [quickOpenVisible, setQuickOpenVisible] = useState(false);
  const fileEvents = useMemo(() => createWorkspaceFileEvents(), []);
  const [recent, setRecent] = useRecentFiles(chatRoot, fileEvents);

  useEffect(() => {
    setOpenRequest(null);
    setActiveEditorPath(null);
  }, [chatRoot]);

  const openFile = useCallback(
    (
      path: string,
      options?: { pinned?: boolean; focus?: boolean; reveal?: EditorLineReveal },
      project = false
    ): void => {
      setOfProject(project);
      nonce.current += 1;
      setOpenRequest({
        path,
        pinned: options?.pinned ?? true,
        nonce: nonce.current,
        ...(options?.focus ? { focus: true } : {}),
        ...(options?.reveal ? { reveal: options.reveal } : {})
      });
      setRecent((prev) => pushRecent(prev, path));
      showEditor();
    },
    [showEditor, setOfProject, setRecent]
  );

  const revealInExplorer = useCallback(
    (path: string): void => {
      nonce.current += 1;
      setRevealRequest({ path, nonce: nonce.current });
      showExplorer();
    },
    [showExplorer]
  );

  const revealActiveFile = useCallback((): void => {
    if (activeEditorPath) revealInExplorer(activeEditorPath);
  }, [activeEditorPath, revealInExplorer]);

  const openQuickOpen = useCallback((): void => {
    if (!chatRoot || modalOpen()) return;
    setQuickOpenVisible(true);
  }, [chatRoot]);

  const search = useCallback(
    (query: string, limit: number) => fileIO.searchFiles(query, limit),
    [fileIO]
  );
  // Composer `#file` references share the runtime ranking with Quick Open.
  const searchMentions = useCallback(
    (query: string) => fileIO.searchFiles(query, FILE_MENTION_LIMIT),
    [fileIO]
  );

  const quickOpenNode: JSX.Element | null = quickOpenVisible ? (
    <QuickOpen
      mode={theme}
      search={search}
      recent={recent}
      onClose={() => setQuickOpenVisible(false)}
      onOpen={(path, pinned, line) =>
        openFile(path, { pinned, focus: true, ...(line ? { reveal: { line } } : {}) })
      }
    />
  ) : null;

  return {
    openFile,
    /** Chat links / Changes tab: pinned open, like Swift Files; answer links reveal their line. */
    openEditorFile: useCallback(
      (path: string, reveal?: EditorLineReveal) =>
        openFile(path, { pinned: true, ...(reveal ? { reveal } : {}) }),
      [openFile]
    ),
    /** A file of the project folder itself (the project home). */
    openProjectFile: useCallback(
      (path: string) => openFile(path, { pinned: true }, true),
      [openFile]
    ),
    openQuickOpen,
    revealActiveFile,
    searchMentions: chatRoot ? searchMentions : undefined,
    activeEditorPath,
    revealRequest,
    fileEvents,
    quickOpenNode,
    editorProps: {
      workspaceRoot,
      fileIO: editorIO,
      openRequest,
      filesRevision,
      fileEvents,
      onActivePathChange: setActiveEditorPath,
      onRevealInExplorer: revealInExplorer,
      onOpenExternal: (absolutePath: string) => {
        void openProjectFile(absolutePath).catch(() => undefined);
      },
      onRevealInOs: (absolutePath: string) => {
        void openManagedPath(absolutePath, true).catch(() => undefined);
      },
      onQuickOpen: openQuickOpen,
      onClose: hideEditor
    }
  };
}

export type WorkspaceFiles = ReturnType<typeof useWorkspaceFiles>;
