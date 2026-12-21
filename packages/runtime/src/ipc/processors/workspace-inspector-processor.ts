import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { IpcClientAuthTier } from "../method-risk-map.js";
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
  renderDocumentPreview: documentPreview,
  readTablePreview: tablePreview,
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
    case "workspaceFileOperation":
    case "workingFolderStatus":
      return handleWorkspaceExplorerAction(deps, method, params, {
        denyHidden: context.clientAuthTier === "companion"
      });
  }

  if (!Object.hasOwn(INSPECTOR_ACTIONS, method)) return { handled: false };
  return { handled: true, result: await INSPECTOR_ACTIONS[method]!(deps, params, signal) };
}
