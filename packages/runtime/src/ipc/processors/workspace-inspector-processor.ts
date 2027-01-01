import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { IpcClientAuthTier } from "../method-risk-map.js";
import {
  commitFilesForUser,
  draftCommitMessage,
  gitCommitFiles,
  gitCommitHunks
} from "./git-commit-actions.js";
import { gitHistory, gitHistoryCommit, revertCommitForUser } from "./git-history-actions.js";
import { handleWorkspaceExplorerAction } from "./workspace-explorer-processor.js";
import {
  changePreview,
  discardGitFile,
  discardGitHunk,
  documentPreview,
  killShellTask,
  listShellTasks,
  loadGitChanges,
  mediaTranscript,
  readShellTask,
  resizeShellTask,
  startShellTask,
  notebookPreview,
  tablePreview,
  writeShellTask,
  writeWorkspaceFileAction
} from "./workspace-inspector-actions.js";
import {
  IPC_WORKSPACE_INSPECTOR_METHODS,
  type IpcActionResult,
  type IpcMethod
} from "../protocol.js";

export interface WorkspaceInspectorProcessorContext {
  deps: IpcServerDeps;
  /** The caller's tier; a companion (phone) reads no dot path. */
  clientAuthTier?: IpcClientAuthTier;
}

type InspectorAction = (deps: IpcServerDeps, params: unknown, signal?: AbortSignal) => unknown;

const INSPECTOR_ACTIONS: Record<string, InspectorAction> = {
  startInspectorShellTask: startShellTask,
  readInspectorShellTask: readShellTask,
  listInspectorShellTasks: listShellTasks,
  writeInspectorShellTask: writeShellTask,
  killInspectorShellTask: killShellTask,
  resizeInspectorShellTask: resizeShellTask,
  loadWorkspaceGitChanges: loadGitChanges,
  discardWorkspaceGitFile: discardGitFile,
  discardWorkspaceGitHunk: discardGitHunk,
  loadGitCommitFiles: gitCommitFiles,
  loadGitCommitHunks: gitCommitHunks,
  draftGitCommitMessage: draftCommitMessage,
  commitGitFiles: commitFilesForUser,
  loadGitHistory: gitHistory,
  loadGitHistoryCommit: gitHistoryCommit,
  revertGitCommit: revertCommitForUser,
  renderDocumentPreview: documentPreview,
  readTablePreview: tablePreview,
  readNotebookPreview: notebookPreview,
  fileChangePreview: changePreview,
  readMediaTranscript: mediaTranscript,
  writeWorkspaceFile: writeWorkspaceFileAction
};

export async function handleWorkspaceInspectorAction(
  context: WorkspaceInspectorProcessorContext,
  method: string,
  params: unknown,
  signal?: AbortSignal
): Promise<IpcActionResult> {
  if (!IPC_WORKSPACE_INSPECTOR_METHODS.has(method as IpcMethod)) return { handled: false };
  const { deps } = context;

  switch (method) {
    case "listWorkspaceFiles":
    case "readWorkspaceFile":
    case "searchWorkspaceFiles":
    case "searchWorkspaceText":
    case "workspaceFileOperation":
    case "workingFolderStatus":
      return handleWorkspaceExplorerAction(deps, method, params, {
        denyHidden: context.clientAuthTier === "companion"
      });
  }

  if (!Object.hasOwn(INSPECTOR_ACTIONS, method)) return { handled: false };
  return { handled: true, result: await INSPECTOR_ACTIONS[method]!(deps, params, signal) };
}
