/**
 * Discard of a session's own git worktree (the inverse of `createSessionWorktree`).
 *
 * Fails closed: every refusal is decided before anything is stopped or deleted,
 * and only the checkout `createSessionWorktree` made for that session (its folder
 * in one of the project's worktree homes) is ever removed. Session-level facts (is the
 * session running, which record to unbind) belong to the caller.
 */

import { existsSync, readdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import { isPathInsideOrSame } from "@mokun/core";
import path from "node:path";
import { gitDeadline } from "../platform/learned-exec.js";
import { parseWorktreeListPorcelain } from "../tools/git-workflow-policy.js";
import { killShellTasksInside } from "../tools/shell/shell-task-registry.js";
import { hostGitLearned } from "../workspace/host-git.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import { updateSessionRecord } from "./session-store.js";
import { canonicalizeSessionWorkspace } from "../tools/workspace-write/session-workspace-scope.js";
import {
  KEPT_COPY_SUFFIX,
  sessionWorktreeHomes,
  sessionWorktreeName,
  subAgentWorktreeHomes
} from "../tools/session-worktree-homes.js";
import { transcriptAfterWorktree, type WorktreeEnd } from "./session-worktree-release.js";
import { validateWorktreeBranchName } from "../tools/session-worktree.js";
import { unlinkDependencyDirs } from "../tools/worktree-dependency-links.js";

export type DiscardSessionWorktreeFailureCode =
  | "not_session_worktree"
  | "worktree_dirty"
  | "branch_unmerged"
  | "branch_checked_out"
  | "git_failed";

export interface DiscardSessionWorktreeInput {
  sessionId: string;
  repoRoot: string;
  worktreePath: string;
  gitBranch: string;
  /** Also delete `gitBranch` (default: keep it). */
  deleteBranch?: boolean;
  /** Discard uncommitted changes in the checkout. */
  forceDirty?: boolean;
  /** With `deleteBranch`: delete a branch whose commits the repository's HEAD lacks. */
  forceUnmerged?: boolean;
}

export type DiscardSessionWorktreeOutcome =
  | {
      ok: true;
      /** False when the checkout was already gone (a stale registration is pruned). */
      worktreeRemoved: boolean;
      branchDeleted: boolean;
      /** The branch could not be deleted after the checkout was removed. */
      branchDeleteError?: string;
      stoppedBackgroundTasks: number;
    }
  | {
      ok: false;
      code: DiscardSessionWorktreeFailureCode;
      message: string;
      /** `worktree_dirty`: changed or untracked paths. */
      dirtyFiles?: number;
      /** `branch_unmerged`: commits on the branch that the repository's HEAD does not contain. */
      unmergedCommits?: number;
      /** Set once the failure came after the checkout's background tasks were stopped. */
      stoppedBackgroundTasks?: number;
    };

type Refusal = Extract<DiscardSessionWorktreeOutcome, { ok: false }>;

const refuse = (
  code: DiscardSessionWorktreeFailureCode,
  message: string,
  extra: Partial<Refusal> = {}
): Refusal => ({ ok: false, code, message, ...extra });

/** Same folder identity as `createSessionWorktree` stored it, whatever the spelling (symlinked tmp, trailing slash). */
function slotIdentity(folder: string): string {
  const resolved = path.resolve(folder);
  return path.join(canonicalizeSessionWorkspace(path.dirname(resolved)), path.basename(resolved));
}

/** Git on a session's worktree or its repository, hooks off. */
export async function worktreeGit(
  cwd: string,
  args: string[],
  op: string,
  priorMs = 10_000
): Promise<string> {
  const { stdout } = await hostGitLearned(args, { cwd }, gitDeadline(op, priorMs));
  return stdout;
}

/** Commits on `branch` that the repository's HEAD does not contain; null when the branch does not exist. */
async function unmergedCommitCount(repoRoot: string, branch: string): Promise<number | null> {
  const ref = `refs/heads/${branch}`;
  try {
    await worktreeGit(repoRoot, ["rev-parse", "--verify", "--quiet", ref], "rev-parse", 5_000);
  } catch (error) {
    noteSuppressedError("session-worktree-discard.unmergedCommitCount", error, "probe");
    return null;
  }
  return Number(
    (await worktreeGit(repoRoot, ["rev-list", "--count", `HEAD..${ref}`], "rev-list")).trim()
  );
}

/** Uncommitted paths of the checkout, and the sub-agents' copies kept because something in them was not merged. */
async function dirtyFileCount(worktreePath: string): Promise<number> {
  const out = await worktreeGit(worktreePath, ["status", "--porcelain"], "status", 5_000);
  const changed = out.split("\n").filter((line) => line.trim().length > 0).length;
  const copies = subAgentWorktreeHomes(worktreePath)[0]!;
  const kept = existsSync(copies)
    ? readdirSync(copies).filter((name) => name.endsWith(KEPT_COPY_SUFFIX)).length
    : 0;
  return changed + kept;
}

interface DiscardPlan {
  /** The checkout's folder exists and git lists it. */
  removeCheckout: boolean;
  /** The branch exists and the caller asked for it to go. */
  removeBranch: boolean;
}

/** Every refusal, decided before anything is stopped or deleted. */
async function planDiscard(input: DiscardSessionWorktreeInput): Promise<DiscardPlan | Refusal> {
  const { repoRoot, worktreePath, gitBranch } = input;
  const target = slotIdentity(worktreePath);
  const entries = parseWorktreeListPorcelain(
    await worktreeGit(repoRoot, ["worktree", "list", "--porcelain"], "worktree-list")
  );
  const registered = entries.some((entry) => slotIdentity(entry.path) === target);
  const present = existsSync(worktreePath);
  if (present && !registered) {
    return refuse(
      "not_session_worktree",
      "This folder is not a git worktree of the session's repository."
    );
  }
  if (present && input.forceDirty !== true) {
    const dirtyFiles = await dirtyFileCount(worktreePath);
    if (dirtyFiles > 0) {
      return refuse("worktree_dirty", `The worktree has ${dirtyFiles} uncommitted path(s).`, {
        dirtyFiles
      });
    }
  }
  let removeBranch = false;
  if (input.deleteBranch === true) {
    if (
      entries.some(
        (entry) => entry.branch === `refs/heads/${gitBranch}` && slotIdentity(entry.path) !== target
      )
    ) {
      return refuse(
        "branch_checked_out",
        `Branch ${gitBranch} is checked out in another worktree.`
      );
    }
    const unmerged = await unmergedCommitCount(repoRoot, gitBranch);
    if (unmerged !== null && unmerged > 0 && input.forceUnmerged !== true) {
      return refuse(
        "branch_unmerged",
        `Branch ${gitBranch} has ${unmerged} commit(s) that are not in the repository's current HEAD.`,
        { unmergedCommits: unmerged }
      );
    }
    removeBranch = unmerged !== null;
  }
  return { removeCheckout: present && registered, removeBranch };
}

async function executeDiscard(
  input: DiscardSessionWorktreeInput,
  plan: DiscardPlan
): Promise<DiscardSessionWorktreeOutcome> {
  const { repoRoot, worktreePath, gitBranch } = input;
  // Tasks first: a dev server rewriting its cache while the folder is removed
  // makes the removal fail half-way.
  const stoppedBackgroundTasks = killShellTasksInside(worktreePath);
  // Named by the checkout's identity, which is gone with its folder.
  const copies = subAgentWorktreeHomes(worktreePath)[0]!;
  try {
    if (plan.removeCheckout) unlinkDependencyDirs(worktreePath);
    const args = plan.removeCheckout
      ? ["worktree", "remove", ...(input.forceDirty === true ? ["--force"] : []), worktreePath]
      : ["worktree", "prune"];
    await worktreeGit(
      repoRoot,
      args,
      plan.removeCheckout ? "worktree-remove" : "worktree-prune",
      30_000
    );
    if (plan.removeCheckout && existsSync(copies)) {
      await rm(copies, { recursive: true, force: true });
      await worktreeGit(repoRoot, ["worktree", "prune"], "worktree-prune", 30_000);
    }
  } catch (error) {
    return refuse("git_failed", unknownErrorMessage(error), { stoppedBackgroundTasks });
  }
  let branchDeleted = false;
  let branchDeleteError: string | undefined;
  if (plan.removeBranch) {
    try {
      await worktreeGit(repoRoot, ["branch", "-D", "--", gitBranch], "branch-delete");
      branchDeleted = true;
    } catch (error) {
      branchDeleteError = unknownErrorMessage(error);
    }
  }
  return {
    ok: true,
    worktreeRemoved: plan.removeCheckout,
    branchDeleted,
    ...(branchDeleteError ? { branchDeleteError } : {}),
    stoppedBackgroundTasks
  };
}

/** Remove the session's checkout, stop the model's tasks inside it, optionally delete its branch. */
export async function discardSessionWorktree(
  input: DiscardSessionWorktreeInput
): Promise<DiscardSessionWorktreeOutcome> {
  const { sessionId, repoRoot, worktreePath, gitBranch } = input;
  const own = sessionWorktreeHomes(repoRoot).map((home) =>
    slotIdentity(path.join(home, sessionWorktreeName(sessionId)))
  );
  if (!own.includes(slotIdentity(worktreePath))) {
    return refuse(
      "not_session_worktree",
      "This folder is not the worktree Mokun created for this session."
    );
  }
  const branchError = await validateWorktreeBranchName(gitBranch);
  if (branchError) return refuse("not_session_worktree", branchError);
  try {
    const plan = await planDiscard(input);
    return "ok" in plan ? plan : await executeDiscard(input, plan);
  } catch (error) {
    return refuse("git_failed", unknownErrorMessage(error));
  }
}

/**
 * Drop a saved session's worktree binding: its tools, checkpoints and git
 * facts fall back to the project root. True when the record exists unbound.
 * `end` also closes its transcript; an open chat closes its own (`withoutCheckpoints`).
 */
export function unbindSessionWorktree(sessionId: string, end?: WorktreeEnd): boolean {
  let found = false;
  let changed = false;
  const endedAt = Date.now();
  const written = updateSessionRecord(sessionId, (data) => {
    found = true;
    changed = Boolean(data.worktreePath || data.gitBranch || data.repoRoot);
    if (!changed) return false;
    // A record attributed to the checkout itself would keep serving a folder that is gone.
    if (
      data.repoRoot &&
      data.worktreePath &&
      data.workspaceRoot &&
      isPathInsideOrSame(data.worktreePath, data.workspaceRoot)
    ) {
      data.workspaceRoot = data.repoRoot;
    }
    delete data.worktreePath;
    delete data.gitBranch;
    delete data.repoRoot;
    if (end) data.messages = transcriptAfterWorktree(data.messages, end, endedAt);
    return true;
  });
  return found && (written || !changed);
}
