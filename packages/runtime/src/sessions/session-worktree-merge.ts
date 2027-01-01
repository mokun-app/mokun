/**
 * Brings the commits of a session's own worktree into the branch the project
 * folder has checked out.
 *
 * Fails closed: whether the merge is clean is settled on git objects alone
 * (`merge-tree`), so a conflict or a project file in the way is an answer and
 * never a half-merged project folder. Committing what is still uncommitted and
 * removing the checkout afterwards belong to the caller.
 */

import { IDENTITY_UNKNOWN_RE } from "../tools/git/git-commit.js";
import { gitErrorDetail } from "../tools/git/git-failure.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { asScalarString } from "../utils/unknown-record.js";
import { worktreeGit } from "./session-worktree-discard.js";

export interface SessionWorktreeRef {
  repoRoot: string;
  worktreePath: string;
}

/** What a merge would bring over. */
export interface SessionWorktreeSummary {
  /** The branch checked out in the worktree now. */
  branch: string;
  /** The branch the project folder has checked out: the one a merge goes into. */
  base: string;
  /** Commits `base` does not have. */
  commits: number;
  /** Files these commits and the uncommitted changes touch. */
  files: number;
  /** Uncommitted paths in the worktree. */
  uncommitted: string[];
}

export type MergeSessionWorktreeFailureCode =
  | "detached_head"
  | "nothing_to_merge"
  | "conflict"
  | "project_changes"
  | "identity_missing"
  | "git_failed";

export type MergeSessionWorktreeOutcome =
  | { ok: true; branch: string; base: string; head: string; commits: number; files: number }
  | {
      ok: false;
      code: MergeSessionWorktreeFailureCode;
      message: string;
      /** `conflict`: files both sides changed. `project_changes`: the project's own uncommitted files in the way. */
      files?: string[];
    };

type Refusal = Extract<MergeSessionWorktreeOutcome, { ok: false }>;

const refuse = (
  code: MergeSessionWorktreeFailureCode,
  message: string,
  files?: string[]
): Refusal => ({ ok: false, code, message, ...(files ? { files } : {}) });

const nulList = (text: string): string[] => text.split("\0").filter((entry) => entry !== "");

/** The checked-out branch; null on a detached HEAD. */
async function branchOf(folder: string): Promise<string | null> {
  try {
    const out = await worktreeGit(folder, ["symbolic-ref", "--quiet", "--short", "HEAD"], "head");
    return out.trim() || null;
  } catch (error) {
    noteSuppressedError("session-worktree-merge.branchOf", error, "probe");
    return null;
  }
}

/** Every uncommitted path, a move by both its names. */
async function uncommittedPaths(folder: string): Promise<string[]> {
  const args = ["status", "--porcelain", "-z", "--no-renames", "-uall"];
  return nulList(await worktreeGit(folder, args, "status")).map((entry) => entry.slice(3));
}

async function branchPair(
  ref: SessionWorktreeRef
): Promise<{ branch: string; base: string } | null> {
  const [branch, base] = await Promise.all([branchOf(ref.worktreePath), branchOf(ref.repoRoot)]);
  return branch && base ? { branch, base } : null;
}

async function commitsAhead(repoRoot: string, branch: string): Promise<number> {
  const range = `HEAD..refs/heads/${branch}`;
  return Number((await worktreeGit(repoRoot, ["rev-list", "--count", range], "rev-list")).trim());
}

/** Files the branch changed since it left the project's. */
async function branchFiles(repoRoot: string, branch: string): Promise<string[]> {
  const range = `HEAD...refs/heads/${branch}`;
  const args = ["diff", "--name-only", "--no-renames", "-z", range, "--"];
  return nulList(await worktreeGit(repoRoot, args, "diff"));
}

/** Null when either folder is on no branch: there is nothing to name a merge by. */
export async function summarizeSessionWorktree(
  ref: SessionWorktreeRef
): Promise<SessionWorktreeSummary | null> {
  const pair = await branchPair(ref);
  if (!pair) return null;
  const [commits, committed, uncommitted] = await Promise.all([
    commitsAhead(ref.repoRoot, pair.branch),
    branchFiles(ref.repoRoot, pair.branch),
    uncommittedPaths(ref.worktreePath)
  ]);
  const files = new Set([...committed, ...uncommitted]).size;
  return { ...pair, commits, files, uncommitted };
}

/** The files a merge would leave in conflict; empty when it is clean. */
async function conflictingFiles(repoRoot: string, branch: string): Promise<string[]> {
  const args = ["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z"];
  try {
    await worktreeGit(repoRoot, [...args, "HEAD", `refs/heads/${branch}`], "merge-tree", 30_000);
    return [];
  } catch (error) {
    // Exit 1 is the conflict: the tree it wrote, then the files.
    const { code, stdout } = error as { code?: unknown; stdout?: unknown };
    if (code !== 1) throw error;
    return nulList(asScalarString(stdout)).slice(1);
  }
}

/**
 * The project's uncommitted files a merge of `incoming` would run into. Git
 * also refuses a true merge over anything staged, whichever file it is.
 */
async function projectFilesInTheWay(repoRoot: string, incoming: string[]): Promise<string[]> {
  const touched = new Set(incoming);
  const staged = await worktreeGit(
    repoRoot,
    ["diff", "--cached", "--name-only", "--no-renames", "-z"],
    "diff"
  );
  const own = await uncommittedPaths(repoRoot);
  return [...new Set([...nulList(staged), ...own.filter((file) => touched.has(file))])];
}

function refuseOver(inTheWay: string[]): Refusal | null {
  if (inTheWay.length === 0) return null;
  const said = "The project folder has uncommitted changes in the way.";
  return refuse("project_changes", said, inTheWay);
}

/**
 * The refusal a merge would meet in the project folder once the worktree's open changes are
 * committed: known before that commit, so a merge that cannot happen changes nothing.
 */
export async function projectChangesInTheWay(ref: SessionWorktreeRef): Promise<Refusal | null> {
  try {
    const pair = await branchPair(ref);
    if (!pair) return null;
    const [committed, open] = await Promise.all([
      branchFiles(ref.repoRoot, pair.branch),
      uncommittedPaths(ref.worktreePath)
    ]);
    return refuseOver(await projectFilesInTheWay(ref.repoRoot, [...committed, ...open]));
  } catch (error) {
    return refuse("git_failed", gitErrorDetail(error));
  }
}

async function runMerge(repoRoot: string, branch: string): Promise<Refusal | null> {
  try {
    // Named in full so a tag of the same name never wins; the message keeps git's usual short form.
    const title = `Merge branch '${branch}'`;
    const args = ["merge", "--no-autostash", "-m", title, `refs/heads/${branch}`];
    await worktreeGit(repoRoot, args, "merge", 60_000);
    return null;
  } catch (error) {
    try {
      await worktreeGit(repoRoot, ["merge", "--abort"], "merge-abort", 30_000);
    } catch (abortError) {
      // Git had refused before it started: no merge to take back.
      noteSuppressedError("session-worktree-merge.abort", abortError, "probe");
    }
    const detail = gitErrorDetail(error);
    return IDENTITY_UNKNOWN_RE.test(detail)
      ? refuse("identity_missing", "Git has no author identity here (user.name / user.email).")
      : refuse("git_failed", detail);
  }
}

export async function mergeSessionWorktree(
  ref: SessionWorktreeRef
): Promise<MergeSessionWorktreeOutcome> {
  const { repoRoot } = ref;
  try {
    const pair = await branchPair(ref);
    if (!pair) {
      return refuse(
        "detached_head",
        "The project folder and the worktree must both be on a branch."
      );
    }
    const { branch, base } = pair;
    const commits = await commitsAhead(repoRoot, branch);
    if (commits === 0) return refuse("nothing_to_merge", `${base} already has every commit.`);
    const conflicts = await conflictingFiles(repoRoot, branch);
    if (conflicts.length > 0) {
      return refuse("conflict", `${base} and ${branch} changed the same lines.`, conflicts);
    }
    const incoming = await branchFiles(repoRoot, branch);
    const blocked = refuseOver(await projectFilesInTheWay(repoRoot, incoming));
    if (blocked) return blocked;
    const failed = await runMerge(repoRoot, branch);
    if (failed) return failed;
    const head = (await worktreeGit(repoRoot, ["rev-parse", "HEAD"], "rev-parse")).trim();
    return { ok: true, branch, base, head, commits, files: incoming.length };
  } catch (error) {
    return refuse("git_failed", gitErrorDetail(error));
  }
}
