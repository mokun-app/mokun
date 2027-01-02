/**
 * What happened on a pull request since the last look: the difference between
 * what was remembered and what GitHub says now, and nothing else. No clock, no
 * network, no chat, so every rule of looking after one is a test on two values.
 *
 * - A failed check is news once per commit. The same check failing on a later
 *   commit without a green run in between means the fix did not hold: that is
 *   `check_stuck`, which asks the user instead of trying again.
 * - A comment is news once, by its id.
 * - A conflict with the base is told once until it is gone; how it is resolved
 *   is the user's decision.
 * - Merged or closed ends the care.
 */

import type { PullRequestComment } from "../../tools/git/git-pr-comments.js";
import type { PullRequestStatus } from "../../tools/git/git-pr-tools.js";

/** The pull request as one look found it. */
export interface PullRequestLook {
  status: PullRequestStatus;
  headSha: string;
  /** GitHub would merge it now: no conflict, required checks and reviews there. */
  mergeable: boolean;
  /** It conflicts with its base; absent while GitHub has not worked that out. */
  conflicted?: boolean;
  /** The chat's branch holds commits GitHub does not have. */
  unpushed?: boolean;
  /** Comments that count and were not known yet. */
  comments: PullRequestComment[];
  /** Ids to pass as known at the next look. */
  commentIds: string[];
}

/** What is remembered of a pull request between two looks. */
export interface PullRequestMemory {
  commentIds: string[];
  /** Per failed check the commit it was last reported for; dropped once it is green. */
  failedChecks: Record<string, string>;
  /** Failed again after a fix: left to the user until it is green. */
  stuckChecks: string[];
  /** The commit the user was told is ready to merge. */
  readyFor?: string;
  /** The user was told of the conflict with the base that is still there. */
  conflicted?: true;
}

export interface FailedCheck {
  name: string;
  url?: string;
}

export type PullRequestEvent =
  | { kind: "check_failed"; checks: FailedCheck[] }
  | { kind: "check_stuck"; checks: FailedCheck[] }
  | { kind: "commented"; comments: PullRequestComment[] }
  | { kind: "ready" }
  | { kind: "conflict" }
  | { kind: "ended"; how: "merged" | "closed" };

/** Which kinds of news the user wants worked on. */
export interface PullRequestInterest {
  checks: boolean;
  comments: boolean;
}

/**
 * What is remembered before the first look: comments older than the newest
 * commit, which may have answered them. What came after it is still open, and
 * so is a check that is red now.
 */
export function firstMemory(
  comments: readonly PullRequestComment[],
  headCommittedAt: string
): PullRequestMemory {
  const answeredUntil = Date.parse(headCommittedAt);
  return {
    commentIds: comments
      .filter((comment) => !(Date.parse(comment.at) > answeredUntil))
      .map((comment) => comment.id),
    failedChecks: {},
    stuckChecks: []
  };
}

/** Red checks by name: two workflows may run a check of the same name. */
function failedByName(look: PullRequestLook): Map<string, FailedCheck> {
  const byName = new Map<string, FailedCheck>();
  for (const check of look.status.checks.failing) {
    if (!byName.has(check.name)) byName.set(check.name, check);
  }
  return byName;
}

function judgeChecks(
  memory: PullRequestMemory,
  look: PullRequestLook
): { fresh: FailedCheck[]; stuck: FailedCheck[]; next: Omit<PullRequestMemory, "commentIds"> } {
  const failed = failedByName(look);
  // Only a finished run says that a check is green again.
  const settled = look.status.checks.pending === 0;
  const kept = (name: string) => failed.has(name) || !settled;
  const failedChecks = Object.fromEntries(
    Object.entries(memory.failedChecks).filter(([name]) => kept(name))
  );
  const stuckChecks = memory.stuckChecks.filter(kept);
  const fresh: FailedCheck[] = [];
  const stuck: FailedCheck[] = [];
  for (const [name, check] of failed) {
    const reportedFor = memory.failedChecks[name];
    if (reportedFor === look.headSha) continue;
    failedChecks[name] = look.headSha;
    if (stuckChecks.includes(name)) continue;
    if (reportedFor === undefined) fresh.push(check);
    else {
      stuck.push(check);
      stuckChecks.push(name);
    }
  }
  return { fresh, stuck, next: { failedChecks, stuckChecks } };
}

/** The news of one look, and what to remember for the next. */
export function pullRequestNews(
  memory: PullRequestMemory,
  look: PullRequestLook,
  interest: PullRequestInterest
): { events: PullRequestEvent[]; memory: PullRequestMemory } {
  const { state, checks } = look.status;
  if (state === "merged" || state === "closed") {
    return { events: [{ kind: "ended", how: state }], memory };
  }
  const events: PullRequestEvent[] = [];
  // Checks nobody works on stay unreported, so switching the work on finds what is red then.
  const judged = interest.checks ? judgeChecks(memory, look) : undefined;
  if (judged?.fresh.length) events.push({ kind: "check_failed", checks: judged.fresh });
  if (judged?.stuck.length) events.push({ kind: "check_stuck", checks: judged.stuck });
  if (interest.comments && look.comments.length > 0) {
    events.push({ kind: "commented", comments: look.comments });
  }
  const green = checks.state === "passing" || checks.state === "none";
  const ready =
    state === "open" && green && look.mergeable && !look.unpushed && look.comments.length === 0;
  if (ready && memory.readyFor !== look.headSha) events.push({ kind: "ready" });
  const readyFor = ready ? look.headSha : memory.readyFor;
  const conflicted = look.conflicted ?? memory.conflicted === true;
  if (conflicted && !memory.conflicted) events.push({ kind: "conflict" });
  return {
    events,
    memory: {
      failedChecks: judged?.next.failedChecks ?? memory.failedChecks,
      stuckChecks: judged?.next.stuckChecks ?? memory.stuckChecks,
      commentIds: [...new Set([...look.commentIds, ...look.comments.map((comment) => comment.id)])],
      ...(readyFor ? { readyFor } : {}),
      ...(conflicted ? { conflicted } : {})
    }
  };
}
