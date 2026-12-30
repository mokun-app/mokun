/**
 * The right inspector element. Handlers go through `useStableActions` and the
 * element is rebuilt only when a fact it shows changes (artifacts, plan,
 * sources, transcript for the run log, selection …), so a stream patch that
 * touches none of them leaves the inspector and the window chrome around it
 * untouched.
 */

import { useCallback, useMemo } from "react";
import type { JSX } from "react";
import { Inspector } from "../features/inspector/Inspector.js";
import { InspectorRail } from "../features/inspector/InspectorRail.js";
import { FilesPanel } from "../features/inspector/FilesPanel.js";
import { ExplorerPanel } from "../features/inspector/ExplorerPanel.js";
import {
  ChatOverviewPanel,
  type ChatOverviewPanelProps
} from "../features/inspector/ChatOverviewPanel.js";
import { AgentsPanel } from "../features/inspector/AgentsPanel.js";
import { RunLogPanel } from "../features/inspector/RunLogPanel.js";
import {
  runningTaskCount,
  useBackgroundTasks,
  type BackgroundTasks
} from "../features/inspector/use-background-tasks.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import {
  gitUnanswered,
  hasUnseenArtifacts,
  type InspectorState
} from "../application/inspector-store.js";
import {
  enabledInspectorPanels,
  resolveInspectorPanel,
  backgroundSlotAvailable,
  sessionHasShellWork,
  type InspectorPanel,
  type InspectorTabAvailability
} from "../application/inspector-slots.js";
import { isSubAgentRunning } from "../domain/sub-agent-runs.js";
import { useStableActions } from "../features/chat/stable-actions.js";
import { useFolderPanel } from "./use-folder-panel.js";
import { openProjectFile } from "../infrastructure/tauri/desktop-bridge.js";
import type { ShellNodesInput } from "./use-shell-nodes.js";

function useInspectorActions(input: ShellNodesInput) {
  const { commands, inspectorCommands, workspaceFiles } = input;
  return useStableActions({
    selectPanel: inspectorCommands.selectPanel,
    selectSubAgent: inspectorCommands.selectSubAgent,
    selectArtifact: inspectorCommands.selectArtifact,
    markArtifactsSeen: inspectorCommands.markArtifactsSeen,
    renderDocumentPages: inspectorCommands.renderDocumentPages,
    promoteArtifact: (path: string) => void inspectorCommands.promoteArtifact(path),
    removeLibraryEntry: (path: string) => void inspectorCommands.removeLibraryEntry(path),
    selectGitFile: inspectorCommands.selectGitFile,
    discardFile: (path: string, isUntracked: boolean) =>
      void inspectorCommands.discardFile(path, isUntracked),
    discardHunk: (path: string, patchBody: string) =>
      void inspectorCommands.discardHunk(path, patchBody),
    reloadGit: () => void inspectorCommands.loadGitChanges(),
    focusCanvas: input.focusCanvas,
    openCanvas: input.openCanvas,
    openUpload: input.openUpload,
    revealUpload: input.revealUpload,
    openEditorFile: input.openEditorFile,
    openFile: workspaceFiles.openFile,
    undoOperation: async (runId: string, path: string) =>
      (await commands.revertCheckpointFile(runId, path)) === true,
    changeWorkingFolder: input.changeWorkingFolder
  });
}

type InspectorActions = ReturnType<typeof useInspectorActions>;

/** The Changes tab: the workspace's git diff list. */
function changesPanel(
  mode: ThemeMode,
  inspector: InspectorState,
  loading: boolean,
  actions: InspectorActions
): JSX.Element {
  return (
    <FilesPanel
      mode={mode}
      files={inspector.gitFiles}
      error={inspector.gitError}
      loading={loading || gitUnanswered(inspector)}
      selectedFileId={inspector.selectedGitFileId}
      onSelectFile={actions.selectGitFile}
      onOpenFile={actions.openEditorFile}
      onDiscardFile={actions.discardFile}
      onDiscardHunk={actions.discardHunk}
      onReload={actions.reloadGit}
    />
  );
}

/** The Overview slot (Chat only): plan, the chat's files and sources. */
function overviewPanel(p: {
  input: ShellNodesInput;
  actions: InspectorActions;
  inspector: InspectorState;
  todos: ChatOverviewPanelProps["todos"];
  sources: ChatOverviewPanelProps["sources"];
}): JSX.Element {
  const { input, actions, inspector } = p;
  return (
    <ChatOverviewPanel
      mode={input.theme}
      artifacts={inspector.artifacts}
      selectedPath={inspector.selectedArtifactPath}
      onSelect={actions.selectArtifact}
      sessionId={input.view.focusedSessionId}
      loader={input.previewLoader}
      canvasPath={input.canvasPath}
      onFocusCanvas={actions.focusCanvas}
      onOpenCanvas={actions.openCanvas}
      onOpen={actions.openUpload}
      onReveal={actions.revealUpload}
      revealLabel={input.revealInFileManagerLabel}
      homeDir={input.homeDir}
      renderDocumentPages={actions.renderDocumentPages}
      onPromote={actions.promoteArtifact}
      onRemoveFromLibrary={actions.removeLibraryEntry}
      openInDesign={input.openInDesign}
      todos={p.todos}
      sources={p.sources}
      onViewed={actions.markArtifactsSeen}
    />
  );
}

/** What every slot shows of itself — enablement, unread dot, count badge; the strip and the rail share it. */
function useSlotFacts(
  input: ShellNodesInput,
  inspector: InspectorState,
  folderAvailable: boolean,
  background: BackgroundTasks
) {
  const { subAgentRuns } = input.chatOverview;
  // Background is reachable while the runtime lists a task (whichever turn started it) or the
  // transcript ran shell work (a restored session keeps its run entries).
  const { messages } = input.view.stream;
  const runLogAvailable = backgroundSlotAvailable(background.tasks.length, messages);
  const agentsAvailable = subAgentRuns.length > 0;
  const availability = useMemo<InspectorTabAvailability>(
    () => ({
      folderAvailable,
      // The runtime says whether the workspace is a repository (`repo`); only Code has Changes.
      gitAvailable: folderAvailable && inspector.gitAvailable,
      agentsAvailable,
      runLogAvailable
    }),
    [folderAvailable, inspector.gitAvailable, agentsAvailable, runLogAvailable]
  );
  const unreadArtifacts = hasUnseenArtifacts(inspector);
  const runningAgents = subAgentRuns.filter(isSubAgentRunning).length;
  const runningBackground = runningTaskCount(background.tasks);
  const unread = useMemo(() => ({ overview: unreadArtifacts }), [unreadArtifacts]);
  const badges = useMemo(
    () => ({ agents: runningAgents, runlog: runningBackground }),
    [runningAgents, runningBackground]
  );
  return { availability, unread, badges };
}

function useGitStatusByPath(files: ReadonlyArray<{ path: string; status: string }>) {
  return useMemo(() => Object.fromEntries(files.map((file) => [file.path, file.status])), [files]);
}

/** The inspector's column and its rail: the same slots, one availability. */
export interface InspectorNodes {
  inspector: JSX.Element;
  rail: JSX.Element;
}

export function useInspectorNode(input: ShellNodesInput): InspectorNodes {
  const {
    theme,
    inspectorCommands,
    view,
    previewLoader,
    surface,
    workspaceFiles,
    canvasPath,
    chatOverview,
    openInDesign,
    openWorkspaceInDesign,
    homeDir,
    revealInFileManagerLabel
  } = input;
  const { inspector, shellTaskApi, editorFileIO, gitLoading } = inspectorCommands;
  const isChat = surface === "chat";
  const { sources, workingFolder, subAgentRuns } = chatOverview;
  const { workspaceRoot, todos, workspaceFilesRevision, messages } = view.stream;
  // The explorer's folder: Code its workspace, Chat the attached working folder.
  const folderAvailable = isChat
    ? workingFolder !== null
    : (workspaceRoot ?? input.workspaceRoot).trim().length > 0;
  const { fileEvents, activeEditorPath, revealRequest } = workspaceFiles;

  const actions = useInspectorActions(input);
  const folderPanel = useFolderPanel(input, actions);

  const gitStatusByPath = useGitStatusByPath(inspector.gitFiles);

  // Only a visible inspector surface that can offer the slot polls: Code always, Chat once the
  // transcript ran shell work, and only once the runtime connection is ready.
  const backgroundActive =
    view.connection === "ready" &&
    input.inspectorVisible &&
    (surface === "code" || sessionHasShellWork(messages));
  const background = useBackgroundTasks(
    shellTaskApi,
    `${workspaceRoot ?? ""}|${view.focusedSessionId ?? ""}`,
    backgroundActive
  );
  const { availability, unread, badges } = useSlotFacts(
    input,
    inspector,
    folderAvailable,
    background
  );

  const rail = useInspectorRailNode({
    input,
    availability,
    activePanel: inspector.activePanel,
    selectPanel: actions.selectPanel,
    unread,
    badges
  });
  const inspectorNode = useMemo(
    () => (
      <Inspector
        mode={theme}
        surface={surface}
        availability={availability}
        activePanel={inspector.activePanel}
        onSelectPanel={actions.selectPanel}
        unread={unread}
        badges={badges}
        panels={{
          overview: overviewPanel({
            input,
            actions,
            inspector,
            todos,
            sources
          }),
          folder: isChat ? (
            folderPanel
          ) : (
            <ExplorerPanel
              mode={theme}
              workspaceRoot={workspaceRoot}
              listDir={editorFileIO.listDir}
              searchFiles={editorFileIO.searchFiles}
              searchText={editorFileIO.searchText}
              fileOperation={editorFileIO.fileOperation}
              onUndoOperation={actions.undoOperation}
              filesRevision={workspaceFilesRevision}
              fileEvents={fileEvents}
              activePath={activeEditorPath}
              revealRequest={revealRequest}
              gitStatus={gitStatusByPath}
              onOpenFile={actions.openFile}
              onOpenExternal={(path) => void openProjectFile(path).catch(() => {})}
              onReveal={actions.revealUpload}
              revealLabel={revealInFileManagerLabel}
              onOpenInCanvas={actions.openCanvas}
              onOpenInDesign={openWorkspaceInDesign}
            />
          ),
          changes: changesPanel(theme, inspector, gitLoading, actions),
          agents: (
            <AgentsPanel
              mode={theme}
              runs={subAgentRuns}
              selectedId={inspector.selectedSubAgentId}
              onSelect={actions.selectSubAgent}
            />
          ),
          runlog: <RunLogPanel mode={theme} background={background} />
        }}
      />
    ),
    [
      actions,
      theme,
      surface,
      isChat,
      inspector,
      availability,
      unread,
      badges,
      subAgentRuns,
      todos,
      sources,
      view.focusedSessionId,
      previewLoader,
      openInDesign,
      openWorkspaceInDesign,
      canvasPath,
      revealInFileManagerLabel,
      homeDir,
      workspaceRoot,
      editorFileIO,
      folderPanel,
      workspaceFilesRevision,
      fileEvents,
      activeEditorPath,
      revealRequest,
      gitStatusByPath,
      gitLoading,
      messages,
      background
    ]
  );
  return { inspector: inspectorNode, rail };
}

/** The rail: a slot opens the popover on its panel; the open slot closes it again. */
function useInspectorRailNode(p: {
  input: ShellNodesInput;
  availability: InspectorTabAvailability;
  activePanel: InspectorPanel | null;
  selectPanel: (panel: InspectorPanel) => void;
  unread: Partial<Record<InspectorPanel, boolean>>;
  badges: Partial<Record<InspectorPanel, number>>;
}): JSX.Element {
  const { input, availability, activePanel, selectPanel, unread, badges } = p;
  const { theme, surface, rail } = input;
  const shown = resolveInspectorPanel(
    activePanel,
    enabledInspectorPanels(availability, surface),
    surface
  );
  const { open, close, openPopover, ref } = rail;
  const onSelectPanel = useCallback(
    (panel: InspectorPanel) => {
      if (open && panel === shown) {
        close();
        return;
      }
      selectPanel(panel);
      openPopover();
    },
    [open, shown, close, selectPanel, openPopover]
  );
  return (
    <InspectorRail
      mode={theme}
      surface={surface}
      availability={availability}
      activePanel={activePanel}
      unread={unread}
      badges={badges}
      open={open}
      onSelectPanel={onSelectPanel}
      railRef={ref}
    />
  );
}
