/** What happens on a pull request that a trigger can wait for. */
export const PULL_REQUEST_OCCASIONS = ["opened", "check_failed", "commented"] as const;
export type PullRequestOccasion = (typeof PULL_REQUEST_OCCASIONS)[number];
