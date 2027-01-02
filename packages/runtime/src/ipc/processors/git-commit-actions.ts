/** The commit card: its files, the drafted message, and the commit the user pressed for. */

import { chatChangedPaths } from "../../checkpoints/checkpoint-recent-writes.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { IpcMethodMap } from "../protocol.js";
import { commitPartsOf, loadGitCommitHunks } from "../workspace-git-commit-parts.js";
import type { ChatFileHistory } from "../workspace-git-foreign-changes.js";
import {
  COMMIT_MESSAGE_REPLY_TOKENS,
  commitGitFiles,
  commitMessageFromReply,
  gitCommitMessageBrief,
  recentSubjects,
  gitCommitNotice,
  loadGitCommitFiles
} from "../workspace-git-commit.js";
import { logRuntimeEvent } from "../../utils/runtime-log.js";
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

type HistoryDeps = Pick<IpcServerDeps, "agentController"> &
  Partial<Pick<IpcServerDeps, "checkpointManager">>;

/** What the displayed chat's runs changed in its folder; undefined without a record of it. */
function chatHistory(deps: HistoryDeps): { files: string[]; history: ChatFileHistory } | undefined {
  const { workspaceRoot } = deps.agentController;
  const checkpoints = deps.checkpointManager;
  // Checkpoint paths are relative to the root the manager records into.
  if (!checkpoints?.listRunFiles || checkpoints.workspaceRoot !== workspaceRoot) return undefined;
  const listRunFiles = checkpoints.listRunFiles.bind(checkpoints);
  const runs = checkpoints.listRuns();
  return {
    files: [...chatChangedPaths({ listRuns: () => runs, listRunFiles })],
    history: { runs: runs.length, versions: (file) => checkpoints.fileVersions?.(file) ?? [] }
  };
}

export function gitCommitFiles(deps: HistoryDeps) {
  const own = chatHistory(deps);
  return loadGitCommitFiles(deps.agentController.workspaceRoot, own?.files, own?.history);
}

/** The hunks of one changed file; those with somebody else's lines are named when the chat changed it too. */
export async function gitCommitHunks(
  deps: HistoryDeps,
  params: unknown
): Promise<IpcMethodMap["loadGitCommitHunks"]["result"]> {
  const { path: file } = asRecordOrEmpty(params);
  if (typeof file !== "string" || !file) return { success: false, error: "A file is required." };
  const own = chatHistory(deps);
  const changed = own?.files.includes(file) ? own.history : undefined;
  return loadGitCommitHunks(deps.agentController.workspaceRoot, file, changed);
}

async function writtenMessage(
  deps: CommitDeps,
  choice: Parameters<typeof gitCommitMessageBrief>[1],
  signal?: AbortSignal
): Promise<IpcMethodMap["draftGitCommitMessage"]["result"]> {
  const window = deps.store.getState().maxContextTokens;
  const brief = await gitCommitMessageBrief(deps.agentController.workspaceRoot, choice, window);
  if (!brief) return { success: false, reason: "nothing_changed" };
  const answer = await deps.agentController
    .warmSideCallLane()
    .run({ brief, replyTokens: COMMIT_MESSAGE_REPLY_TOKENS, coldToo: true }, signal);
  if (!answer.ok) {
    logRuntimeEvent("git", "no commit message drafted", { reason: answer.reason });
    return { success: false, reason: answer.reason };
  }
  const message = commitMessageFromReply(answer.text);
  return message ? { success: true, message } : { success: false, reason: "empty" };
}

async function repeatsEarlierSubject(workspaceRoot: string, message: string): Promise<boolean> {
  const subject = message.split("\n", 1)[0]!.trim();
  return (await recentSubjects(workspaceRoot)).split("\n").some((line) => line.trim() === subject);
}

/** `reason` only says why there is no draft; the user can always write the message. */
export async function draftCommitMessage(
  deps: CommitDeps,
  params: unknown,
  signal?: AbortSignal
): Promise<IpcMethodMap["draftGitCommitMessage"]["result"]> {
  try {
    const root = deps.agentController.workspaceRoot;
    const choice = { paths: namedPaths(params), parts: commitPartsOf(params) };
    const draft = await writtenMessage(deps, choice, signal);
    if (!draft.success || !(await repeatsEarlierSubject(root, draft.message))) return draft;
    // Copied from the style examples, it describes another commit: ask again without them.
    return await writtenMessage(deps, { ...choice, examples: false }, signal);
  } catch (error) {
    return { success: false, reason: unknownErrorMessage(error) };
  }
}

export async function commitFilesForUser(
  deps: CommitDeps,
  params: unknown
): Promise<IpcMethodMap["commitGitFiles"]["result"]> {
  const paths = namedPaths(params);
  const parts = commitPartsOf(params).filter((part) => paths.includes(part.path));
  const { message } = asRecordOrEmpty(params);
  const text = typeof message === "string" ? message.trim() : "";
  if (!text || paths.length === 0) {
    return { success: false, error: "A commit needs a message and at least one file." };
  }
  const result = await commitGitFiles(deps.agentController.workspaceRoot, text, paths, parts);
  deps.refreshGitStrip?.();
  // A running turn reads git itself; a notice would land between its tool calls.
  if (result.success && !deps.store.getState().generating) {
    deps.agentController
      .warmSideCallLane()
      .noteHistoryFact(gitCommitNotice(result.hash, text, paths, parts));
  }
  return result;
}
