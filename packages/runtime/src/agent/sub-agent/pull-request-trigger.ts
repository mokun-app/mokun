/** A trigger on the pull requests of the project's GitHub repository, as a definition file writes it. */

import {
  PULL_REQUEST_OCCASIONS,
  type PullRequestOccasion
} from "../../contracts/pull-request-occasion.js";

export interface PullRequestTrigger {
  kind: "pull_request";
  /** What starts a run, at least one, in the order of `PULL_REQUEST_OCCASIONS`. */
  on: PullRequestOccasion[];
  /** Only the pull requests of the account `gh` is signed in with; absent = everyone's. */
  mine?: boolean;
}

export function parsePullRequestTrigger(
  raw: Record<string, unknown>,
  report: (message: string) => void
): PullRequestTrigger | undefined {
  // One occasion may stand without a list, as people write it by hand.
  const named: unknown[] = Array.isArray(raw.on) ? raw.on : [raw.on];
  const on = PULL_REQUEST_OCCASIONS.filter((occasion) => named.includes(occasion));
  if (on.length === 0 || on.length !== new Set(named).size) {
    report(
      `pull_request trigger dropped: "on" must list one or more of ${PULL_REQUEST_OCCASIONS.join("|")}`
    );
    return undefined;
  }
  if (raw.mine !== undefined && typeof raw.mine !== "boolean") {
    report('pull_request trigger dropped: "mine" must be true or false');
    return undefined;
  }
  return { kind: "pull_request", on, ...(raw.mine === true ? { mine: true } : {}) };
}
