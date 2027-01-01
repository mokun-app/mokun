/**
 * The chat workbench around the transcript: workspace files (explorer ⇄
 * editor), file links, whiteboard and transcription deps, pending MCP trust,
 * interaction answers, composer state and the chat overview facts.
 */

import { workspaceNameFromPath } from "../application/workspace-store.js";
import { chatFilesRoot } from "../domain/chat-roots.js";
import type { Dispatch, SetStateAction } from "react";
import type { AppShellState } from "../application/app-shell-store.js";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import type { AppShellStateModel } from "./use-app-shell-state.js";
import type { AppCommands } from "./use-app-commands.js";
import { useComposerAppState } from "./use-composer-app-state.js";
import { useFileLinkOpener } from "./use-file-link-opener.js";
import { useFolderTranscription } from "./use-folder-transcription.js";
import { useInspectorCommands } from "./use-inspector-commands.js";
import { useInteractionResolve } from "./use-interaction-resolve.js";
import { useProjectTrust } from "./use-project-trust.js";
import { useChatOverviewFacts } from "./use-shell-nodes.js";
import { useWhiteboardDeps } from "./use-whiteboard-deps.js";
import { useWorkspaceFiles } from "./use-workspace-files.js";

export interface AppWorkbenchInput {
  chatStore: ChatStore;
  view: ShellChatView;
  shell: AppShellState;
  setShell: Dispatch<SetStateAction<AppShellState>>;
  canvas: AppShellStateModel["canvas"];
  commands: AppCommands;
  inspectorCommands: ReturnType<typeof useInspectorCommands>;
  /** Opens Settings at a pane id (answer links to a pane). */
  openSettings: (category: string) => void;
}

export function useAppWorkbench(input: AppWorkbenchInput) {
  const { chatStore, view, shell, setShell, canvas, commands, inspectorCommands } = input;
  const workspaceFiles = useWorkspaceFiles(shell.theme, view, inspectorCommands, setShell);
  const openCanvasArtifact = (path: string): void => {
    inspectorCommands.selectArtifact(path);
    canvas.openCanvas(path);
  };
  const openFileLink = useFileLinkOpener({
    surface: shell.surface,
    workspaceRoot: chatFilesRoot(view.stream),
    chatFileRoots: inspectorCommands.chatFileRoots,
    openEditorFile: workspaceFiles.openEditorFile,
    openCanvas: openCanvasArtifact,
    openSettings: input.openSettings
  });
  const whiteboardDeps = useWhiteboardDeps(chatStore);
  const folderTranscription = useFolderTranscription(chatStore);
  const projectTrust = useProjectTrust(
    chatStore,
    commands.ready,
    view.stream.toolDiagnostics.mcpMissingServerNames,
    {
      root: view.stream.workspaceRoot ?? "",
      name:
        shell.surface === "code" && view.stream.workspaceRoot
          ? workspaceNameFromPath(view.stream.workspaceRoot)
          : null
    }
  );
  const interaction = useInteractionResolve(chatStore, view, commands);
  const composerState = useComposerAppState({
    view,
    ready: commands.ready,
    loadThinkingVariants: commands.loadThinkingVariants,
    loadSettings: commands.loadSettings
  });
  const chatOverview = useChatOverviewFacts(
    shell.surface === "chat",
    view,
    inspectorCommands.inspector,
    composerState.workingFolderPath
  );
  return {
    workspaceFiles,
    openCanvasArtifact,
    openFileLink,
    whiteboardDeps,
    folderTranscription,
    projectTrust,
    interaction,
    composerState,
    chatOverview
  };
}
