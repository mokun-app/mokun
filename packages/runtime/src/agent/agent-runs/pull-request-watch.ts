/**
 * What a pull request trigger remembers and which news it starts a run for:
 * pure rules on two values, like the events of a looked-after pull request
 * (`pull-request-care/pull-request-events.ts`), whose verdict on checks it uses.
 *
 * A trigger switched on takes nothing that is already there: open pull
 * requests, checks that are red now and comments written before count as known.
 */

import { asRecord, asRecordOrEmpty } from "../../utils/unknown-record.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { PullRequestComment } from "../../tools/git/git-pr-comments.js";
import type { OpenPullRequest } from "../../tools/git/git-pr-list.js";
import { parsePullRequestMemory } from "../pull-request-care/pull-request-care.js";
import {
  pullRequestNews,
  type FailedCheck,
  type PullRequestMemory
} from "../pull-request-care/pull-request-events.js";
import type { PullRequestOccasion } from "../../contracts/pull-request-occasion.js";

/** What one trigger knows of one pull request. */
export interface WatchedPullRequest {
  /** It was open for others when last seen: opening it is no news. */
  opened?: boolean;
  memory: PullRequestMemory;
  /** Checks that were red when the watch began, and on which commit: not news there. */
  redBefore?: { headSha: string; checks: string[] };
  /** `updatedAt` when its comments were last read: nothing was written until it moves. */
  readAt?: string;
  /** The chats of the runs started for it, oldest first. */
  chats: string[];
}

export interface PullRequestWatch {
  /** ISO time the watch began; older comments are not news. */
  since: string;
  pullRequests: Record<string, WatchedPullRequest>;
}

export type PullRequestWork =
  | { kind: "opened" }
  | { kind: "check_failed"; checks: FailedCheck[] }
  | { kind: "commented"; comments: PullRequestComment[] };

export interface PullRequestVerdict {
  /** What a run is started for; empty when nothing needs one. */
  work: PullRequestWork[];
  /** Checks that failed again after a run: left to the user. */
  stuck?: FailedCheck[];
  /** What to remember once that is done. */
  next: WatchedPullRequest;
}

const nothingKnown = (): WatchedPullRequest => ({
  memory: { commentIds: [], failedChecks: {}, stuckChecks: [] },
  chats: []
});

/** A draft is not open for others yet: it counts as opened once it is ready. */
const isOpened = (pullRequest: OpenPullRequest) => pullRequest.status.state === "open";

/** The watch of a trigger that was just switched on. */
export function beginPullRequestWatch(
  open: readonly OpenPullRequest[],
  now: Date
): PullRequestWatch {
  return {
    since: now.toISOString(),
    pullRequests: Object.fromEntries(
      open.map((pullRequest) => {
        const { status, headSha, updatedAt } = pullRequest;
        const checks = status.checks.failing.map((check) => check.name);
        return [
          status.number,
          {
            ...nothingKnown(),
            ...(isOpened(pullRequest) ? { opened: true } : {}),
            readAt: updatedAt,
            ...(checks.length > 0 ? { redBefore: { headSha, checks } } : {})
          }
        ];
      })
    )
  };
}

/** The checks that turned red since the last look, and those a run could not turn green. */
function judgeChecks(known: WatchedPullRequest, pullRequest: OpenPullRequest) {
  const { status, headSha } = pullRequest;
  const before = known.redBefore?.headSha === headSha ? known.redBefore.checks : [];
  const failing = status.checks.failing.filter((check) => !before.includes(check.name));
  return pullRequestNews(
    known.memory,
    {
      status: { ...status, checks: { ...status.checks, failing } },
      headSha,
      mergeable: false,
      comments: [],
      commentIds: known.memory.commentIds
    },
    { checks: true, comments: false }
  );
}

/** Whether the comments of a pull request have to be read to judge it. */
export function commentsMayBeNew(
  known: WatchedPullRequest | undefined,
  pullRequest: OpenPullRequest
): boolean {
  return known?.readAt !== pullRequest.updatedAt;
}

/** The news of one look at one pull request. `comments` are the new ones that count, read when they may be there. */
export function judgePullRequest(
  on: readonly PullRequestOccasion[],
  known: WatchedPullRequest | undefined,
  pullRequest: OpenPullRequest,
  comments?: { counted: PullRequestComment[]; ids: string[] }
): PullRequestVerdict {
  const verdict: PullRequestVerdict = { work: [], next: { ...(known ?? nothingKnown()) } };
  const { work, next } = verdict;
  if (!next.opened && isOpened(pullRequest)) {
    next.opened = true;
    if (on.includes("opened")) work.push({ kind: "opened" });
  }
  if (on.includes("check_failed")) {
    const { events, memory } = judgeChecks(next, pullRequest);
    next.memory = memory;
    for (const event of events) {
      if (event.kind === "check_failed") work.push({ kind: event.kind, checks: event.checks });
      if (event.kind === "check_stuck") verdict.stuck = event.checks;
    }
  }
  if (comments) {
    next.readAt = pullRequest.updatedAt;
    next.memory = { ...next.memory, commentIds: comments.ids };
    if (comments.counted.length > 0) work.push({ kind: "commented", comments: comments.counted });
  }
  return verdict;
}

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry) => typeof entry === "string") : [];

function parseWatched(value: unknown): WatchedPullRequest {
  const row = asRecordOrEmpty(value);
  const before = asRecord(row.redBefore);
  return {
    ...(row.opened === true ? { opened: true } : {}),
    memory: parsePullRequestMemory(row.memory),
    ...(typeof before?.headSha === "string"
      ? { redBefore: { headSha: before.headSha, checks: strings(before.checks) } }
      : {}),
    ...(typeof row.readAt === "string" ? { readAt: row.readAt } : {}),
    chats: strings(row.chats)
  };
}

/** A stored watch; undefined when there is none, or it cannot be read and begins anew. */
export function parsePullRequestWatch(json: string | undefined): PullRequestWatch | undefined {
  if (!json) return undefined;
  try {
    const row = asRecord(JSON.parse(json));
    if (typeof row?.since !== "string") return undefined;
    const entries = Object.entries(asRecordOrEmpty(row.pullRequests));
    return {
      since: row.since,
      pullRequests: Object.fromEntries(entries.map(([key, value]) => [key, parseWatched(value)]))
    };
  } catch (error) {
    noteSuppressedError("pull-request-watch.parse", error, "probe");
    return undefined;
  }
}
