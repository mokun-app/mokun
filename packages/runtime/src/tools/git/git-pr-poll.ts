import type { PullRequestStatus } from "./git-pr-tools.js";

export const PULL_REQUEST_POLL_PENDING_MS = 20_000; // @provenance design fast while CI runs
export const PULL_REQUEST_POLL_IDLE_MS = 120_000; // @provenance design slow otherwise

/** Next look at a pull request: fast while CI runs, slow otherwise. */
export function nextPullRequestPollMs(pullRequest: PullRequestStatus | null): number {
  const live = pullRequest?.state === "open" || pullRequest?.state === "draft";
  return live && pullRequest.checks.state === "pending"
    ? PULL_REQUEST_POLL_PENDING_MS
    : PULL_REQUEST_POLL_IDLE_MS;
}
