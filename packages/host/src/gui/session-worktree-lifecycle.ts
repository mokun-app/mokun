/** A chat's own worktree from the first message to the merge: the GUI's wiring around `sessions/session-worktree-merge.ts`. */

import {
  commitAllGitFiles,
  mergeSessionWorktree,
  projectChangesInTheWay,
  summarizeSessionWorktree,
  worktreeMergeNotice,
  type IpcServerDeps,
  type MergeSessionWorktreeResult
} from "@mokun/runtime";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import {
  boundWorktreeOf,
  discardBoundSessionWorktree,
  provisionSessionWorktree
} from "./session-worktree-wiring.js";

type WorktreeCall = "startSessionWorktree" | "loadSessionWorktree" | "mergeSessionWorktree";
type Input<K extends WorktreeCall> = Parameters<NonNullable<IpcServerDeps[K]>>[0];
type Answer<K extends WorktreeCall> = ReturnType<NonNullable<IpcServerDeps[K]>>;
type Refusal = Extract<MergeSessionWorktreeResult, { success: false }>;

const refuse = (code: Refusal["code"], error: string, files?: string[]): Refusal => ({
  success: false,
  code,
  error,
  ...(files ? { files } : {})
});

export async function startSessionWorktree(
  ctx: GuiRuntimeContext,
  input: Input<"startSessionWorktree">
): Answer<"startSessionWorktree"> {
  const { sessionId, branchName } = input;
  const state = ctx.sessionHost.get(sessionId)?.store.getState();
  if (!state) return { success: false, error: "No such chat." };
  if (state.messages.length > 0 || typeof boundWorktreeOf(ctx, sessionId) === "object") {
    return { success: false, error: "Only a new chat can be given a worktree." };
  }
  const made = await provisionSessionWorktree(ctx, sessionId, {
    ...(branchName ? { branchName } : {})
  });
  return "error" in made
    ? { success: false, error: made.error }
    : { success: true, branch: made.gitBranch };
}

export async function loadSessionWorktree(
  ctx: GuiRuntimeContext,
  input: Input<"loadSessionWorktree">
): Answer<"loadSessionWorktree"> {
  const bound = boundWorktreeOf(ctx, input.sessionId);
  if (typeof bound === "string") return { success: false, error: "This chat has no worktree." };
  const summary = await summarizeSessionWorktree(bound);
  return summary
    ? { success: true, ...summary }
    : { success: false, error: "The project folder and the worktree must both be on a branch." };
}

/** Commits what `message` is for; the refusal, or null to go on. */
async function commitLeftovers(
  worktreePath: string,
  uncommitted: number,
  message: string | undefined
): Promise<Refusal | null> {
  if (uncommitted === 0) return null;
  const text = message?.trim();
  if (!text) return refuse("uncommitted", "The worktree has uncommitted files.");
  const committed = await commitAllGitFiles(worktreePath, text);
  if (committed.success) return null;
  return committed.identityMissing
    ? refuse("identity_missing", committed.error)
    : refuse("commit_failed", committed.error);
}

/**
 * Commit, merge, then discard the checkout through the one owner of that. The
 * discard never forces: a file that stayed uncommitted keeps the worktree.
 */
export async function mergeBoundSessionWorktree(
  ctx: GuiRuntimeContext,
  input: Input<"mergeSessionWorktree">
): Promise<MergeSessionWorktreeResult> {
  const { sessionId } = input;
  const bound = boundWorktreeOf(ctx, sessionId);
  if (bound === "not_found") return refuse("session_not_found", "No such chat.");
  if (bound === "no_worktree") return refuse("no_worktree", "This chat has no worktree.");
  const scope = ctx.sessionHost.get(sessionId);
  const state = scope?.store.getState();
  if (state && (state.generating || state.isLoading)) {
    return refuse("session_running", "Stop the chat's turn before merging its worktree.");
  }
  const blocked = await projectChangesInTheWay(bound);
  if (blocked) return refuse(blocked.code, blocked.message, blocked.files);
  const before = await summarizeSessionWorktree(bound);
  const unfinished =
    before && (await commitLeftovers(bound.worktreePath, before.uncommitted.length, input.message));
  if (unfinished) return unfinished;

  const merged = await mergeSessionWorktree(bound);
  if (!merged.ok) return refuse(merged.code, merged.message, merged.files);
  const discarded = await discardBoundSessionWorktree(ctx, {
    sessionId,
    deleteBranch: true,
    merged: { branch: merged.branch, base: merged.base }
  });
  const worktreeRemoved = discarded.success;
  scope?.controller
    .warmSideCallLane()
    .noteHistoryFact(
      worktreeMergeNotice({ ...merged, projectRoot: bound.repoRoot, worktreeRemoved })
    );
  const { branch, base, commits, files } = merged;
  return { success: true, branch, base, commits, files, worktreeRemoved };
}
