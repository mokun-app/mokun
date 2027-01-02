/**
 * A local branch that holds a pull request under a name of its own, so a
 * worktree can have its state while the user has the same branch checked out.
 * The branch's git config says what it stands for: `remote` and `merge` as for
 * any tracking branch (`gh pr view` finds the pull request by them), and the
 * marker the GitHub editors write. Only a marked branch is pushed to another
 * name: one that merely tracks `origin/main` must never land there.
 */

import { GIT_NETWORK_CEILING_MS, gitDeadline } from "../../platform/learned-exec.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { hostGitLearned, hostGitSync, runHostProgram } from "../../workspace/host-git.js";

const MARKER = "github-pr-owner-number";
const BRANCH_REF = "refs/heads/";

export interface PullRequestHead {
  number: number;
  url: string;
  branch: string;
  headSha: string;
  fork: boolean;
}

/** Where a new worktree starts, and the config its branch gets. */
export interface WorktreeStart {
  pullRequest: number;
  commit: string;
  branchConfig: ReadonlyArray<readonly [key: string, value: string]>;
}

/** `owner/repo` of a pull request's address. */
function repositoryOf(pullRequestUrl: string): string | undefined {
  return /^https:\/\/[^/]+\/([^/]+\/[^/]+)\/pull\/\d+/.exec(pullRequestUrl)?.[1];
}

/** The remote whose address names `repository`, from `git remote -v`. */
export function remoteOfRepository(listing: string, repository: string): string | undefined {
  const wanted = repository.toLowerCase();
  for (const line of listing.split("\n")) {
    const [name, address] = line.split(/\s+/);
    const path = address?.toLowerCase().replace(/(\.git)?\/?$/, "");
    if (name && (path?.endsWith(`/${wanted}`) || path?.endsWith(`:${wanted}`))) return name;
  }
  return undefined;
}

/** Fetches a pull request's state; throws when no remote of the project holds it. */
export async function fetchPullRequestHead(
  repoRoot: string,
  pullRequest: PullRequestHead
): Promise<WorktreeStart> {
  const { number, url, branch, headSha, fork } = pullRequest;
  const repository = repositoryOf(url);
  const { stdout } = await hostGitLearned(
    ["remote", "-v"],
    { cwd: repoRoot },
    gitDeadline("remote", 5_000)
  );
  const remote = repository && remoteOfRepository(stdout, repository);
  if (!repository || !remote) {
    throw new Error(`No git remote of this project points at ${repository ?? url}.`);
  }
  const source = fork ? `refs/pull/${number}/head` : `${BRANCH_REF}${branch}`;
  await runHostProgram(
    "git",
    ["fetch", "--no-tags", remote, fork ? source : `+${source}:refs/remotes/${remote}/${branch}`],
    {
      cwd: repoRoot,
      learn: { ...gitDeadline("fetch", 60_000), ceilingMs: GIT_NETWORK_CEILING_MS }
    }
  );
  return {
    pullRequest: number,
    commit: headSha,
    branchConfig: [
      ["remote", remote],
      ["merge", source],
      [MARKER, `${repository.replace("/", "#")}#${number}`]
    ]
  };
}

function configValue(root: string, key: string): string {
  try {
    return hostGitSync(["config", "--get", key], { cwd: root }).trim();
  } catch (error) {
    // Exit 1: the key is not set.
    noteSuppressedError("git-pr-branch.config", error, "probe");
    return "";
  }
}

/** The branch HEAD points at, in a linked worktree too; "HEAD" when detached or unreadable. */
export function currentBranchSync(root: string): string {
  try {
    return hostGitSync(["symbolic-ref", "--short", "--quiet", "HEAD"], { cwd: root }).trim();
  } catch (error) {
    noteSuppressedError("git-pr-branch.current", error, "probe");
    return "HEAD";
  }
}

interface PushDestination {
  remote: string;
  /** The branch on the remote; undefined when the pull request came from a fork. */
  branch: string | undefined;
}

/** Where a push of the local `branch` belongs when it holds a pull request; undefined for any other. */
function pullRequestPushDestination(root: string, branch: string): PushDestination | undefined {
  if (branch === "HEAD" || !configValue(root, `branch.${branch}.${MARKER}`)) return undefined;
  const remote = configValue(root, `branch.${branch}.remote`);
  const merge = configValue(root, `branch.${branch}.merge`);
  if (!remote || !merge) return undefined;
  const target = merge.startsWith(BRANCH_REF) ? merge.slice(BRANCH_REF.length) : undefined;
  return { remote, branch: target };
}

export const DEFAULT_REMOTE = "origin";

/** What a push sends where: `local` to `branch` on `remote`. `branch` is undefined for a fork's pull request. */
export interface PushTarget {
  local: string;
  remote: string;
  branch: string | undefined;
}

/**
 * The target of a push call. The current branch goes to the pull request it
 * holds, also when the call names that pull request's branch; everything else
 * goes to the branch of its own name.
 */
export function pushTargetOf(
  root: string,
  asked: { branch: string; remote: string },
  current: string
): PushTarget {
  const held = pullRequestPushDestination(root, current);
  if (held && (!asked.branch || asked.branch === current || asked.branch === held.branch)) {
    return { local: current, remote: held.remote, branch: held.branch };
  }
  const branch = asked.branch || current;
  return { local: branch, remote: asked.remote || DEFAULT_REMOTE, branch };
}

/**
 * Subjects of the commits a push of `local` sends that `remote` does not hold
 * yet, newest first, as the last fetch knows it. Undefined when git cannot tell.
 */
export function unpublishedSubjects(
  root: string,
  { local, remote }: Pick<PushTarget, "local" | "remote">
): string[] | undefined {
  const ref = local === "HEAD" ? local : `${BRANCH_REF}${local}`;
  try {
    return hostGitSync(["log", "--format=%s", ref, "--not", `--remotes=${remote}`, "--"], {
      cwd: root
    })
      .split("\n")
      .filter(Boolean);
  } catch (error) {
    noteSuppressedError("git-pr-branch.unpublished", error, "probe");
    return undefined;
  }
}
