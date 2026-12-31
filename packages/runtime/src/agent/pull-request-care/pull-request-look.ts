/** Reads a pull request the way the event rules need it (`pull-request-events.ts`). */

import {
  newCommentsThatCount,
  type PullRequestComment,
  PULL_REQUEST_COMMENT_FIELDS,
  readCommitTime,
  readPullRequestComments
} from "../../tools/git/git-pr-comments.js";
import { readPullRequestView } from "../../tools/git/git-pr-tools.js";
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

/**
 * One look at pull request `number`. `memory` is what earlier looks left; the
 * first look has none and starts from what the newest commit already answered.
 */
export async function lookAtPullRequest(
  workspaceRoot: string,
  number: number,
  memory: PullRequestMemory | undefined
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
  return {
    look: {
      status,
      headSha,
      mergeable:
        asScalarString(payload.mergeable) === "MERGEABLE" &&
        asScalarString(payload.mergeStateStatus) === "CLEAN",
      comments: counted,
      commentIds: ids
    },
    memory: known
  };
}

/**
 * The comments of pull request `number` written after `since` that count and
 * are not in `known`, with the ids to pass as known at the next look.
 */
export async function readNewPullRequestComments(
  workspaceRoot: string,
  number: number,
  known: readonly string[],
  since: string
): Promise<{ counted: PullRequestComment[]; ids: string[] }> {
  const view = await readPullRequestView(
    workspaceRoot,
    { pr: number },
    PULL_REQUEST_COMMENT_FIELDS
  );
  if (!view) throw new Error(`Pull request #${number} was not found.`);
  const all = await readPullRequestComments(workspaceRoot, number, view.payload);
  const old = firstMemory(all, since).commentIds;
  return newCommentsThatCount(workspaceRoot, all, new Set([...known, ...old]));
}
