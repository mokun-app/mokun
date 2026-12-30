import type { WorkspaceGitChanges } from "./workspace-git-inspector.js";

type DiscardResult = { success: boolean; error?: string };

/**
 * The inspector's git actions as the IPC server's deps carry them (`ifRevisionNot`: the caller's last
 * `revision`; `sessionId`: the chat whose working copy is meant, else the project folder's).
 */
export interface WorkspaceGitInspectorDeps {
  loadWorkspaceGitChanges?: (
    ifRevisionNot?: string,
    sessionId?: string
  ) => Promise<WorkspaceGitChanges>;
  discardWorkspaceGitFile?: (
    filePath: string,
    isUntracked: boolean,
    sessionId?: string
  ) => Promise<DiscardResult>;
  discardWorkspaceGitHunk?: (
    filePath: string,
    patchBody: string,
    sessionId?: string
  ) => Promise<DiscardResult>;
}
