/** `git commit` behind the git tool: the author identity, what gets staged, and a stopped hook. */

import {
  GIT_LOCAL_CEILING_MS,
  gitDeadline,
  gitHookDeadline,
  harnessCutMs
} from "../../platform/learned-exec.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { runHostProgram } from "../../workspace/host-git.js";
import { commitPaths, plannedCommits } from "../git-commit-plan.js";
import { globalGitIdentityEnv } from "../host-git-identity.js";
import { makeCommitSeries, workspaceRelative, type CommitOutcome } from "./git-commit-series.js";
import { gitErrorDetail, outputTail, refTip, retryWait, stoppedByHarness } from "./git-failure.js";
import { mergeStateFor, unfinishedMergeError } from "./git-unfinished-merge.js";

const commitDeadline = () => gitHookDeadline("commit", GIT_LOCAL_CEILING_MS);

/**
 * What a commit needs from git itself: `git var` fails exactly when no author
 * identity can be derived, so the check runs before anything is staged.
 */
export const IDENTITY_MISSING =
  "git has no author identity here (user.name / user.email). Ask the user for the name and " +
  "e-mail address to commit as, then commit again with authorName and authorEmail — never " +
  "invent one. It is used for that commit only; no git config is written.";

/**
 * The identity the user gave for a commit (`authorName` / `authorEmail`), as
 * git's own variables: null unless both are there and the address has an `@`.
 */
export function authorIdentityEnv(args: Record<string, unknown>): Record<string, string> | null {
  const name = typeof args.authorName === "string" ? args.authorName.trim() : "";
  const email = typeof args.authorEmail === "string" ? args.authorEmail.trim() : "";
  if (!name || !email.includes("@")) return null;
  return {
    GIT_AUTHOR_NAME: name,
    GIT_AUTHOR_EMAIL: email,
    GIT_COMMITTER_NAME: name,
    GIT_COMMITTER_EMAIL: email
  };
}

/** git's own wording when author or committer cannot be derived. */
export const IDENTITY_UNKNOWN_RE =
  /identity unknown|empty ident name|unable to auto-detect (?:email|name)/i;

async function identityResolves(workspaceRoot: string, env: Record<string, string>) {
  try {
    for (const variable of ["GIT_AUTHOR_IDENT", "GIT_COMMITTER_IDENT"]) {
      await runHostProgram("git", ["var", variable], {
        cwd: workspaceRoot,
        learn: gitDeadline("var", 5000),
        env
      });
    }
    return true;
  } catch (error) {
    noteSuppressedError("git-commit.gitCommit.identity", error, "probe");
    return false;
  }
}

/**
 * Env that gives the commit an identity: none when git already resolves one
 * (`{}`), the account's global `user.name` / `user.email` when the process
 * cannot see them, the identity the user gave for this commit, or null when
 * no identity exists anywhere.
 */
export async function resolveCommitIdentity(
  workspaceRoot: string,
  args: Record<string, unknown>
): Promise<Record<string, string> | null> {
  if (await identityResolves(workspaceRoot, {})) return {};
  const recovered = await globalGitIdentityEnv(workspaceRoot);
  if (recovered && (await identityResolves(workspaceRoot, recovered))) return recovered;
  const given = authorIdentityEnv(args);
  return given && (await identityResolves(workspaceRoot, given)) ? given : null;
}

interface SingleCommit {
  message: string;
  /** With paths the commit holds exactly those, whatever else was staged before. */
  paths: string[];
  /** Arguments of the `git add` that runs first; none when nothing is left to stage. */
  add?: string[];
}

/** What a commit cut at its deadline left behind: the commit after all, or none. */
async function stoppedCommit(
  workspaceRoot: string,
  message: string,
  stop: { error: unknown; cutMs: number; headBefore: string }
): Promise<CommitOutcome> {
  const { error, cutMs, headBefore } = stop;
  const head = await refTip(workspaceRoot, "HEAD");
  const committed = head !== "" && head !== headBefore;
  const stopped = stoppedByHarness(cutMs, committed);
  if (committed) return { success: true, message, output: "", head, stopped };
  const hookOutput = outputTail(error);
  return {
    success: false,
    error:
      `Git commit was stopped by the harness after ${cutMs} ms while a hook or git was still running; ` +
      `no commit was created.${retryWait(commitDeadline(), cutMs)}${hookOutput ? `\n${hookOutput}` : ""}`,
    stopped
  };
}

/** {@link makeCommit}; one that finishes a merge commits the index, which git allows only whole. */
async function makeCheckedCommit(
  workspaceRoot: string,
  commit: SingleCommit,
  identityEnv: Record<string, string>
): Promise<CommitOutcome> {
  const named = commit.paths.map((file) => workspaceRelative(workspaceRoot, file));
  const state = await mergeStateFor(workspaceRoot, named);
  if (!state.merging) return makeCommit(workspaceRoot, commit, identityEnv);
  const { problem } = state;
  return problem
    ? { success: false, error: unfinishedMergeError(problem), unfinishedMerge: problem }
    : makeCommit(workspaceRoot, { ...commit, paths: [] }, identityEnv);
}

async function makeCommit(
  workspaceRoot: string,
  { message, paths, add }: SingleCommit,
  identityEnv: Record<string, string>
): Promise<CommitOutcome> {
  let headBefore: string | undefined;
  try {
    if (add) {
      await runHostProgram("git", ["add", ...add], {
        cwd: workspaceRoot,
        learn: gitDeadline("add", 10_000)
      });
    }
    headBefore = await refTip(workspaceRoot, "HEAD");
    const { stdout } = await runHostProgram(
      "git",
      ["commit", "-m", message, ...(paths.length > 0 ? ["--", ...paths] : [])],
      { cwd: workspaceRoot, learn: commitDeadline(), env: identityEnv }
    );
    return { success: true, message, output: stdout.trim() };
  } catch (error) {
    const cutMs = harnessCutMs(error);
    if (cutMs !== undefined && headBefore !== undefined) {
      return stoppedCommit(workspaceRoot, message, { error, cutMs, headBefore });
    }
    const detail = gitErrorDetail(error);
    return {
      success: false,
      error: IDENTITY_UNKNOWN_RE.test(detail) ? IDENTITY_MISSING : `Git commit failed: ${detail}`
    };
  }
}

/** Commits what the index at `indexFile` holds; the repository's own index is not touched. Never throws. */
export async function commitIndex(
  workspaceRoot: string,
  message: string,
  indexFile: string
): Promise<CommitOutcome> {
  const identityEnv = await resolveCommitIdentity(workspaceRoot, {});
  if (!identityEnv) return { success: false, error: IDENTITY_MISSING };
  return makeCommit(
    workspaceRoot,
    { message, paths: [] },
    { ...identityEnv, GIT_INDEX_FILE: indexFile }
  );
}

function singleCommitOf(args: Record<string, unknown>): SingleCommit {
  const paths = commitPaths(args.paths);
  const add = paths.length > 0 ? ["--", ...paths] : args.stageAll === true ? ["."] : undefined;
  return {
    message: typeof args.message === "string" ? args.message : "",
    paths,
    ...(add ? { add } : {})
  };
}

async function commitCall(
  workspaceRoot: string,
  args: Record<string, unknown>
): Promise<CommitOutcome> {
  const series = plannedCommits(args);
  const single = singleCommitOf(args);
  if (series && (single.message || single.add)) {
    return {
      success: false,
      error: "No commit was made. Give either commits or message with paths / stageAll, not both."
    };
  }
  if (!series && !single.message) {
    return { success: false, error: "Git commit failed: Commit requires 'message'" };
  }
  const identityEnv = await resolveCommitIdentity(workspaceRoot, args);
  if (!identityEnv) return { success: false, error: IDENTITY_MISSING };
  if (!series) return makeCheckedCommit(workspaceRoot, single, identityEnv);
  return makeCommitSeries(workspaceRoot, series, ({ message, paths, stage }) =>
    makeCheckedCommit(
      workspaceRoot,
      { message, paths, ...(stage.length > 0 ? { add: ["--", ...stage] } : {}) },
      identityEnv
    )
  );
}

/** {@link commitCall}, with a failure of git itself as its outcome. Never throws. */
export async function runCommitCall(
  workspaceRoot: string,
  args: Record<string, unknown>
): Promise<CommitOutcome> {
  try {
    return await commitCall(workspaceRoot, args);
  } catch (error) {
    return { success: false, error: `Git commit failed: ${gitErrorDetail(error)}` };
  }
}

export async function gitCommit(
  workspaceRoot: string,
  args: Record<string, unknown>
): Promise<string> {
  return JSON.stringify(await runCommitCall(workspaceRoot, args));
}
