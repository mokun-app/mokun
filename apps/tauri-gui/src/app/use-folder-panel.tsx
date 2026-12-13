/**
 * The chat inspector's Folder tab: the working-folder tree wired to the
 * displayed chat — folder file IO, runtime revision, turn state and the
 * composer's folder picker. Memoized so a stream patch that touches none of
 * these leaves the inspector untouched (`use-inspector-node.tsx`).
 */

import { useMemo } from "react";
import type { JSX } from "react";
import { LiveWorkingFolderPanel } from "./LiveWorkingFolderPanel.js";
import type { ShellNodesInput } from "./use-shell-nodes.js";

export interface FolderPanelActions {
  undoOperation: (runId: string, path: string) => Promise<boolean>;
  changeWorkingFolder: () => Promise<boolean>;
  /** The chat Canvas beside the transcript, pinned to this path. */
  openCanvas: (path: string) => void;
  openUpload: (path: string) => void;
  revealUpload: (path: string) => void;
}

export function useFolderPanel(input: ShellNodesInput, actions: FolderPanelActions): JSX.Element {
  const { theme, view, inspectorCommands, chatOverview, revealInFileManagerLabel } = input;
  const { editorFileIO } = inspectorCommands;
  const io = useMemo(() => editorFileIO.forRoot("working-folder"), [editorFileIO]);
  const generating = view.stream.scalars.generating === true;
  return useMemo(
    () => (
      <LiveWorkingFolderPanel
        mode={theme}
        io={io}
        sessionId={view.focusedSessionId}
        folderPath={chatOverview.workingFolder}
        filesRevision={view.stream.workspaceFilesRevision}
        generating={generating}
        onUndoOperation={actions.undoOperation}
        onChangeFolder={actions.changeWorkingFolder}
        onOpenCanvas={actions.openCanvas}
        onOpenExternal={actions.openUpload}
        onReveal={actions.revealUpload}
        revealLabel={revealInFileManagerLabel}
      />
    ),
    [
      theme,
      io,
      view.focusedSessionId,
      chatOverview.workingFolder,
      view.stream.workspaceFilesRevision,
      generating,
      actions,
      revealInFileManagerLabel
    ]
  );
}
