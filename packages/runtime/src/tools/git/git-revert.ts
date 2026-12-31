/** `git revert` of one commit of the branch: a new commit takes it back, or nothing stays changed. */

import { gitDeadline, gitHookDeadline, GIT_LOCAL_CEILING_MS } from "../../platform/learned-exec.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { runHostProgram } from "../../workspace/host-git.js";
import { IDENTITY_UNKNOWN_RE, resolveCommitIdentity } from "./git-commit.js";
import { gitErrorDetail, refTip } from "./git-failure.js";

export type GitRevertFailure =
  /** Later commits changed the same lines. */
  | "conflict"
  /** Uncommitted changes stand in the way. */
  | "local_changes"
  /** Its changes are not there any more. */
  | "nothing_left"
  /** A merge, rebase or revert of the user is not finished. */
  | "unfinished"
  | "not_on_branch"
  | "identity"
  | "failed";

export type GitRevertResult =
  | { success: true; hash: string }
  | { success: false; reason: GitRevertFailure; error: string; files?: string[] };

const UNFINISHED_REFS = ["REVERT_HEAD", "CHERRY_PICK_HEAD", "MERGE_HEAD", "REBASE_HEAD"];

async function git(root: string, args: string[]): Promise<string> {
  // `args[0]` is a literal git verb at every call site.
  const { stdout } = await runHostProgram("git", args, {
    cwd: root,
    learn: gitDeadline(args[0] ?? "git", 30_000)
  });
  return stdout;
}

async function succeeds(root: string, args: string[]): Promise<boolean> {
  try {
    await git(root, args);
    return true;
  } catch (error) {
    noteSuppressedError("git-revert.succeeds", error, "probe");
    return false;
  }
}

async function lines(root: string, args: string[]): Promise<string[]> {
  return (await git(root, args)).split("\0").filter(Boolean);
}

function failure(reason: GitRevertFailure, error: string, files?: string[]): GitRevertResult {
  return { success: false, reason, error, ...(files ? { files } : {}) };
}

/** What stopped the revert, after everything it began is taken back. */
async function stopped(root: string, error: unknown): Promise<GitRevertResult> {
  const detail = gitErrorDetail(error);
  const began = (await refTip(root, "REVERT_HEAD")) !== "";
  const conflicts = await lines(root, ["diff", "--name-only", "--diff-filter=U", "-z"]);
  const unchanged = await succeeds(root, ["diff", "--cached", "--quiet"]);
  // Only a revert this call began: the ones before were refused.
  if (began || conflicts.length > 0) await git(root, ["revert", "--abort"]);
  if (conflicts.length > 0) return failure("conflict", detail, conflicts);
  if (IDENTITY_UNKNOWN_RE.test(detail)) return failure("identity", detail);
  if (/would be overwritten/i.test(detail)) return failure("local_changes", detail);
  return failure(
    unchanged && /nothing to commit/i.test(detail) ? "nothing_left" : "failed",
    detail
  );
}

export async function revertCommit(root: string, id: string): Promise<GitRevertResult> {
  const pending = await Promise.all(UNFINISHED_REFS.map((ref) => refTip(root, ref)));
  if (pending.some(Boolean)) return failure("unfinished", "A git operation is not finished.");
  if (!(await succeeds(root, ["merge-base", "--is-ancestor", id, "HEAD"])))
    return failure("not_on_branch", `Commit ${id} is not on this branch.`);
  if (!(await succeeds(root, ["diff", "--cached", "--quiet"])))
    return failure("local_changes", "Something is staged.");
  const identity = await resolveCommitIdentity(root, {});
  if (!identity) return failure("identity", "git has no author identity here.");
  const isMerge = (await refTip(root, `${id}^2`)) !== "";
  try {
    await runHostProgram("git", ["revert", "--no-edit", ...(isMerge ? ["-m", "1"] : []), id], {
      cwd: root,
      learn: gitHookDeadline("commit", GIT_LOCAL_CEILING_MS),
      env: identity
    });
    return { success: true, hash: await refTip(root, "HEAD") };
  } catch (error) {
    return stopped(root, error);
  }
}
