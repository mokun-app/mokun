/**
 * Inspector Folder tab (chat): the displayed chat's working folder as a file
 * tree — the explorer with its `folder` profile. The folder root, the access
 * the chat has there and the files it changed come from the runtime's
 * `workingFolderStatus`; every list / read / search / operation addresses
 * `root: "working-folder"` through the folder file IO. A file the Canvas can
 * render (`canvas-renderer.ts`) opens there on a click, Enter or double-click
 * (the runtime route serves it as `@fs/<path>` behind its preview gate); any
 * other file opens with the system app on Enter or double-click, a single
 * click only selects it (Swift `WorkingFolderOpenTarget`).
 */

import { useCallback, useMemo, type JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { canOpenInCanvas } from "../../domain/canvas-renderer.js";
import { folderChangedDirs, folderMarks } from "../../domain/working-folder.js";
import {
  NO_LIVE_TARGETS,
  folderActivity,
  type LiveFileTarget
} from "../../domain/working-folder-activity.js";
import type { WorkspaceFileIO } from "../../app/workspace-file-io.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { explorerAbsolutePath } from "./explorer-context-menu.js";
import { ExplorerPanel, type ExplorerFolderProfile } from "./ExplorerPanel.js";
import { useWorkingFolderStatus } from "./use-working-folder-status.js";

export interface WorkingFolderPanelProps {
  mode: ThemeMode;
  /** The file IO addressing `root: "working-folder"`. */
  io: WorkspaceFileIO;
  sessionId: string | null;
  /** The chat's folder as the runtime snapshot shows it (re-reads the status on change). */
  folderPath: string | null;
  filesRevision: number;
  generating: boolean;
  /** Undo = `revertCheckpointFile(runId, undoPath)`. */
  onUndoOperation: (runId: string, path: string) => Promise<boolean>;
  /** The composer's folder picker; resolves true when a folder was chosen. */
  onChangeFolder: () => Promise<boolean>;
  /** Pins an absolute path in the chat Canvas (a file `canOpenInCanvas`). */
  onOpenCanvas: (absolutePath: string) => void;
  /** Opens an absolute path with the OS default app (Rust containment-validated). */
  onOpenExternal: (absolutePath: string) => void;
  onReveal: (absolutePath: string) => void;
  revealLabel?: string | undefined;
  /** The files the running steps read or write now (`liveFileTargets`); the matching rows pulse. */
  liveTargets?: readonly LiveFileTarget[];
}

const NO_GIT: Readonly<Record<string, string>> = {};

function NoFolderYet({ mode, scanning }: { mode: ThemeMode; scanning: boolean }): JSX.Element {
  return scanning ? (
    <EmptyState
      mode={mode}
      glyph="circle-notch"
      title={uiText("inspector.explorer.scanning")}
      text={uiText("inspector.explorer.scanningHint")}
    />
  ) : (
    <EmptyState
      mode={mode}
      glyph="folder"
      title={uiText("inspector.folder.none")}
      text={uiText("inspector.folder.noneHint")}
    />
  );
}

export function WorkingFolderPanel({
  mode,
  io,
  sessionId,
  folderPath,
  filesRevision,
  generating,
  onUndoOperation,
  onChangeFolder,
  onOpenCanvas,
  onOpenExternal,
  onReveal,
  revealLabel = uiText("inspector.artifact.reveal"),
  liveTargets = NO_LIVE_TARGETS
}: WorkingFolderPanelProps): JSX.Element {
  const { status, fresh, highlightPath, refresh } = useWorkingFolderStatus({
    fetchStatus: io.workingFolderStatus,
    sessionId,
    folderPath,
    filesRevision,
    generating
  });
  const root = status?.root ?? null;
  const changes = status?.changes;
  const activity = useMemo(() => folderActivity(liveTargets, root ?? ""), [liveTargets, root]);

  const profile = useMemo<ExplorerFolderProfile | undefined>(() => {
    if (!status || !changes) return undefined;
    const marks = folderMarks(changes);
    return {
      access: status.access,
      marks,
      changedDirs: folderChangedDirs(changes),
      // Files still on disk, like the marks (Swift `presentChanges`).
      changedCount: marks.size,
      fresh,
      highlightPath,
      activity,
      onChangeFolder: () => void onChangeFolder(),
      onRefresh: refresh
    };
  }, [status, changes, fresh, highlightPath, activity, onChangeFolder, refresh]);

  const openFile = useCallback(
    (path: string, options: { pinned: boolean }): void => {
      if (!root) return;
      const absolutePath = explorerAbsolutePath(root, path);
      if (canOpenInCanvas(absolutePath)) onOpenCanvas(absolutePath);
      else if (options.pinned) onOpenExternal(absolutePath);
    },
    [root, onOpenCanvas, onOpenExternal]
  );

  if (!status) return <NoFolderYet mode={mode} scanning={status === undefined} />;
  return (
    <ExplorerPanel
      mode={mode}
      workspaceRoot={status.root}
      listDir={io.listDir}
      searchFiles={io.searchFiles}
      searchText={io.searchText}
      gitStatus={NO_GIT}
      folder={profile}
      filesRevision={filesRevision}
      fileOperation={io.fileOperation}
      onUndoOperation={onUndoOperation}
      onOpenFile={openFile}
      onReveal={onReveal}
      revealLabel={revealLabel}
    />
  );
}
