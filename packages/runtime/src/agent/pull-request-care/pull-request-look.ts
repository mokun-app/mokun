/** Reads a pull request the way the event rules need it (`pull-request-events.ts`). */

import {
  newCommentsThatCount,
  type PullRequestComment,
  PULL_REQUEST_COMMENT_FIELDS,
  readCommitTime,
  readPullRequestComments,
  withoutOwnComments
} from "../../tools/git/git-pr-comments.js";
import { readPullRequestView } from "../../tools/git/git-pr-tools.js";
import { gitDeadline } from "../../platform/learned-exec.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { hostGitLearned } from "../../workspace/host-git.js";
import { asScalarString } from "../../utils/unknown-record.js";
import {
  firstMemory,
  type PullRequestLook,
  type PullRequestMemory
} from "./pull-request-events.js";

const LOOK_FIELDS = [
  "headRefOid",
  "mergeable",
  "mergeStateStatus",
  ...PULL_REQUEST_COMMENT_FIELDS
] as const;

/** Whether the folder's branch of that name holds commits beyond `headSha`; false when git cannot tell. */
export async function holdsUnpushed(
  root: string,
  branch: string,
  headSha: string
): Promise<boolean> {
  try {
    const { stdout } = await hostGitLearned(
      ["rev-list", "--count", `${headSha}..refs/heads/${branch}`, "--"],
      { cwd: root },
      gitDeadline("rev-list", 10_000)
    );
    return Number(stdout) > 0;
  } catch (error) {
    noteSuppressedError("pull-request-look.holdsUnpushed", error, "probe");
    return false;
  }
}

/**
 * One look at pull request `number`. `memory` is what earlier looks left; the
 * first look has none and starts from what the newest commit already answered.
 * `wroteText` knows the chat's own words: its replies on GitHub are no news.
 */
export async function lookAtPullRequest(
  workspaceRoot: string,
  number: number,
  memory: PullRequestMemory | undefined,
  wroteText: (body: string) => boolean = () => false
): Promise<{ look: PullRequestLook; memory: PullRequestMemory }> {
  const view = await readPullRequestView(workspaceRoot, { pr: number }, LOOK_FIELDS);
  if (!view) throw new Error(`Pull request #${number} was not found.`);
  const { status, payload } = view;
  const headSha = asScalarString(payload.headRefOid);
  const all = await readPullRequestComments(workspaceRoot, number, payload);
  const known = memory ?? firstMemory(all, await readCommitTime(workspaceRoot, headSha));
  const { counted, ids } = await newCommentsThatCount(
    workspaceRoot,
    all,
    new Set(known.commentIds)
  );
  const mergeable = asScalarString(payload.mergeable);
  const workedOut = mergeable === "MERGEABLE" || mergeable === "CONFLICTING";
  return {
    look: {
      status,
      headSha,
      mergeable: mergeable === "MERGEABLE" && asScalarString(payload.mergeStateStatus) === "CLEAN",
      ...(workedOut ? { conflicted: mergeable === "CONFLICTING" } : {}),
      unpushed: await holdsUnpushed(workspaceRoot, status.branch, headSha),
      comments: await withoutOwnComments(workspaceRoot, counted, wroteText),
      commentIds: ids
    },
    memory: known
  };
}

/**
 * The comments of pull request `number` written after `since` that count and
 * are not in `known`, with the ids to pass as known at the next look. `wroteText`
 * knows the words of the chats that worked on it: their replies there are no news.
 */
export async function readNewPullRequestComments(
  workspaceRoot: string,
  number: number,
  known: readonly string[],
  since: string,
  wroteText: (body: string) => boolean
): Promise<{ counted: PullRequestComment[]; ids: string[] }> {
  const view = await readPullRequestView(
    workspaceRoot,
    { pr: number },
    PULL_REQUEST_COMMENT_FIELDS
  );
  if (!view) throw new Error(`Pull request #${number} was not found.`);
  const all = await readPullRequestComments(workspaceRoot, number, view.payload);
  const old = firstMemory(all, since).commentIds;
  const { counted, ids } = await newCommentsThatCount(
    workspaceRoot,
    all,
    new Set([...known, ...old])
  );
  return { counted: await withoutOwnComments(workspaceRoot, counted, wroteText), ids };
}
