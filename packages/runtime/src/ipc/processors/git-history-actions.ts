/** The changes column's commits: the list, one commit, and undoing one in a new commit. */

import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { IpcMethodMap } from "../protocol.js";
import { revertCommit } from "../../tools/git/git-revert.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { asRecordOrEmpty } from "../../utils/unknown-record.js";
import { gitRevertNotice } from "../workspace-git-commit.js";
import { isCommitId, loadGitHistory, loadGitHistoryCommit } from "../workspace-git-history.js";

// The controller's root is the folder the chat works in: its worktree, when it has one.
type Deps = Pick<IpcServerDeps, "agentController" | "store"> &
  Partial<Pick<IpcServerDeps, "refreshGitStrip">>;

export function gitHistory(deps: Pick<IpcServerDeps, "agentController">, params: unknown) {
  const { query, skip } = asRecordOrEmpty(params);
  return loadGitHistory(deps.agentController.workspaceRoot, {
    ...(typeof query === "string" ? { query } : {}),
    ...(typeof skip === "number" ? { skip } : {})
  });
}

export function gitHistoryCommit(deps: Pick<IpcServerDeps, "agentController">, params: unknown) {
  return loadGitHistoryCommit(deps.agentController.workspaceRoot, asRecordOrEmpty(params).id);
}

export async function revertCommitForUser(
  deps: Deps,
  params: unknown
): Promise<IpcMethodMap["revertGitCommit"]["result"]> {
  const { id } = asRecordOrEmpty(params);
  if (!isCommitId(id))
    return { success: false, reason: "failed", error: "A commit id is required." };
  // It changes files a running turn may be reading or writing.
  if (deps.store.getState().generating) {
    return { success: false, reason: "running", error: "The chat is working." };
  }
  const root = deps.agentController.workspaceRoot;
  try {
    const result = await revertCommit(root, id);
    if (result.success) {
      deps.agentController.warmSideCallLane().noteHistoryFact(gitRevertNotice(id, result.hash));
    }
    return result;
  } catch (error) {
    return { success: false, reason: "failed", error: unknownErrorMessage(error) };
  } finally {
    deps.refreshGitStrip?.();
  }
}
