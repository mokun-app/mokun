/** The commit card: its files, the drafted message, and the commit the user pressed for. */

import { chatChangedPaths } from "../../checkpoints/checkpoint-recent-writes.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { IpcMethodMap } from "../protocol.js";
import {
  COMMIT_MESSAGE_REPLY_TOKENS,
  commitGitFiles,
  commitMessageFromReply,
  gitCommitMessageBrief,
  gitCommitNotice,
  loadGitCommitFiles
} from "../workspace-git-commit.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { asRecordOrEmpty } from "../../utils/unknown-record.js";

// The controller's root is the folder the chat works in: its worktree, when it has one.
type CommitDeps = Pick<IpcServerDeps, "agentController" | "store"> &
  Partial<Pick<IpcServerDeps, "refreshGitStrip">>;

function namedPaths(params: unknown): string[] {
  const { paths } = asRecordOrEmpty(params);
  return Array.isArray(paths)
    ? paths.filter((entry): entry is string => typeof entry === "string" && entry !== "")
    : [];
}

export function gitCommitFiles(
  deps: Pick<IpcServerDeps, "agentController"> & Partial<Pick<IpcServerDeps, "checkpointManager">>
) {
  const { workspaceRoot } = deps.agentController;
  const checkpoints = deps.checkpointManager;
  // Checkpoint paths are relative to the root the manager records into.
  if (!checkpoints?.listRunFiles || checkpoints.workspaceRoot !== workspaceRoot) {
    return loadGitCommitFiles(workspaceRoot);
  }
  const listRunFiles = checkpoints.listRunFiles.bind(checkpoints);
  const runs = checkpoints.listRuns();
  return loadGitCommitFiles(
    workspaceRoot,
    chatChangedPaths({ listRuns: () => runs, listRunFiles }),
    { runs: runs.length, versions: (file) => checkpoints.fileVersions?.(file) ?? [] }
  );
}

/** `reason` only says why there is no draft; the user can always write the message. */
export async function draftCommitMessage(
  deps: CommitDeps,
  params: unknown,
  signal?: AbortSignal
): Promise<IpcMethodMap["draftGitCommitMessage"]["result"]> {
  try {
    const window = deps.store.getState().maxContextTokens;
    const brief = await gitCommitMessageBrief(
      deps.agentController.workspaceRoot,
      namedPaths(params),
      window
    );
    if (!brief) return { success: false, reason: "nothing_changed" };
    const answer = await deps.agentController
      .warmSideCallLane()
      .run({ brief, replyTokens: COMMIT_MESSAGE_REPLY_TOKENS, coldToo: true }, signal);
    if (!answer.ok) return { success: false, reason: answer.reason };
    const message = commitMessageFromReply(answer.text);
    return message ? { success: true, message } : { success: false, reason: "empty" };
  } catch (error) {
    return { success: false, reason: unknownErrorMessage(error) };
  }
}

export async function commitFilesForUser(
  deps: CommitDeps,
  params: unknown
): Promise<IpcMethodMap["commitGitFiles"]["result"]> {
  const paths = namedPaths(params);
  const { message } = asRecordOrEmpty(params);
  const text = typeof message === "string" ? message.trim() : "";
  if (!text || paths.length === 0) {
    return { success: false, error: "A commit needs a message and at least one file." };
  }
  const result = await commitGitFiles(deps.agentController.workspaceRoot, text, paths);
  deps.refreshGitStrip?.();
  // A running turn reads git itself; a notice would land between its tool calls.
  if (result.success && !deps.store.getState().generating) {
    deps.agentController
      .warmSideCallLane()
      .noteHistoryFact(gitCommitNotice(result.hash, text, paths));
  }
  return result;
}
