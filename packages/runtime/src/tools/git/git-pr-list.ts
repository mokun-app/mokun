/** The open pull requests of a repository in one read, for a watcher that compares looks. */

import { GIT_NETWORK_CEILING_MS } from "../../platform/learned-exec.js";
import { opClass } from "../../utils/learned-deadline.js";
import { asRecord, asScalarString } from "../../utils/unknown-record.js";
import {
  ghExecFile,
  PR_STATUS_FIELDS,
  pullRequestStatusOf,
  type PullRequestStatus
} from "./git-pr-tools.js";

/** @provenance cap Pull requests one look reads; the newest come first. */
const MAX_OPEN_PULL_REQUESTS = 100;

export interface OpenPullRequest {
  status: PullRequestStatus;
  headSha: string;
  /** The branch it is to be merged into. */
  base: string;
  author: string;
  /** Its branch lies in another repository, which this one's remotes cannot push to. */
  fork: boolean;
  /** Moves with every comment, commit and edit. */
  updatedAt: string;
}

const LIST_FIELDS = [
  PR_STATUS_FIELDS,
  "headRefOid",
  "baseRefName",
  "author",
  "isCrossRepository",
  "updatedAt"
].join(",");

function openPullRequestOf(row: Record<string, unknown>): OpenPullRequest {
  return {
    status: pullRequestStatusOf(row),
    headSha: asScalarString(row.headRefOid),
    base: asScalarString(row.baseRefName),
    author: asScalarString(asRecord(row.author)?.login),
    fork: row.isCrossRepository === true,
    updatedAt: asScalarString(row.updatedAt)
  };
}

/** `complete` is false when there are more open ones than a look reads. */
export async function listOpenPullRequests(
  workspaceRoot: string
): Promise<{ pullRequests: OpenPullRequest[]; complete: boolean }> {
  const limit = String(MAX_OPEN_PULL_REQUESTS);
  const { stdout } = await ghExecFile(
    ["pr", "list", "--state", "open", "--limit", limit, "--json", LIST_FIELDS],
    {
      cwd: workspaceRoot,
      learn: {
        key: opClass("gh", "pr-list"),
        priorMs: 30_000,
        ceilingMs: GIT_NETWORK_CEILING_MS
      },
      maxBuffer: 32 * 1024 * 1024
    }
  );
  const rows = JSON.parse(stdout) as unknown;
  const pullRequests = (Array.isArray(rows) ? rows : [])
    .map(asRecord)
    .filter((row): row is Record<string, unknown> => row !== undefined)
    .map(openPullRequestOf);
  return { pullRequests, complete: pullRequests.length < MAX_OPEN_PULL_REQUESTS };
}

/** The GitHub account `gh` is signed in with. */
export async function readGithubLogin(workspaceRoot: string): Promise<string> {
  const { stdout } = await ghExecFile(["api", "user", "--jq", ".login"], {
    cwd: workspaceRoot,
    learn: { key: opClass("gh", "user"), priorMs: 20_000, ceilingMs: GIT_NETWORK_CEILING_MS }
  });
  return stdout.trim();
}
