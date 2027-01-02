/**
 * What people wrote on a pull request: conversation comments, reviews and the
 * comments on single lines. Anyone can write on a public repository, so a
 * comment counts only when its author may write to the repository; GitHub's
 * `authorAssociation` narrows the field (a member may still have read access
 * only), the permission of the account decides.
 */

import { GIT_NETWORK_CEILING_MS } from "../../platform/learned-exec.js";
import { opClass } from "../../utils/learned-deadline.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { asRecord, asScalarString } from "../../utils/unknown-record.js";
import { ghExecFile } from "./git-pr-tools.js";

export interface PullRequestComment {
  /** Stable across reads: the GitHub node or comment id with its kind. */
  id: string;
  author: string;
  body: string;
  /** ISO time it was posted. */
  at: string;
  url?: string;
  /** The file and line a review comment is about. */
  path?: string;
  line?: number;
}

const TEAM_ASSOCIATIONS = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);
const WRITE_PERMISSIONS = new Set(["admin", "maintain", "write"]);

function rowsOf(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.map(asRecord).filter((row): row is Record<string, unknown> => row !== undefined)
    : [];
}

function loginOf(value: unknown): string {
  return asScalarString(asRecord(value)?.login);
}

/** Comments with text by accounts GitHub ties to the repository, oldest first. */
export function teamComments(input: {
  comments: unknown;
  reviews: unknown;
  lineComments: unknown;
}): PullRequestComment[] {
  const found: PullRequestComment[] = [];
  const add = (row: Record<string, unknown>, association: unknown, comment: PullRequestComment) => {
    if (!TEAM_ASSOCIATIONS.has(asScalarString(association).toUpperCase())) return;
    if (row.isMinimized === true || !comment.author || !comment.body.trim()) return;
    found.push(comment);
  };
  for (const row of rowsOf(input.comments)) {
    const url = asScalarString(row.url);
    add(row, row.authorAssociation, {
      id: `comment:${asScalarString(row.id)}`,
      author: loginOf(row.author),
      body: asScalarString(row.body),
      at: asScalarString(row.createdAt),
      ...(url ? { url } : {})
    });
  }
  for (const row of rowsOf(input.reviews)) {
    // A review not submitted yet is its author's draft.
    if (!asScalarString(row.submittedAt)) continue;
    add(row, row.authorAssociation, {
      id: `review:${asScalarString(row.id)}`,
      author: loginOf(row.author),
      body: asScalarString(row.body),
      at: asScalarString(row.submittedAt)
    });
  }
  for (const row of rowsOf(input.lineComments)) {
    const url = asScalarString(row.html_url);
    const path = asScalarString(row.path);
    const line = Number(row.line ?? row.original_line);
    add(row, row.author_association, {
      id: `line:${asScalarString(row.id)}`,
      author: loginOf(row.user),
      body: asScalarString(row.body),
      at: asScalarString(row.created_at),
      ...(url ? { url } : {}),
      ...(path ? { path } : {}),
      ...(Number.isInteger(line) && line > 0 ? { line } : {})
    });
  }
  return found.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
}

async function ghJson(workspaceRoot: string, args: string[], op: string): Promise<unknown> {
  const { stdout } = await ghExecFile(args, {
    cwd: workspaceRoot,
    learn: { key: opClass("gh", op), priorMs: 20_000, ceilingMs: GIT_NETWORK_CEILING_MS },
    maxBuffer: 8 * 1024 * 1024
  });
  return JSON.parse(stdout) as unknown;
}

/** Whether the account may write to the repository; undefined when GitHub gave no answer. */
async function mayWrite(workspaceRoot: string, login: string): Promise<boolean | undefined> {
  try {
    const answer = asRecord(
      await ghJson(
        workspaceRoot,
        ["api", `repos/{owner}/{repo}/collaborators/${encodeURIComponent(login)}/permission`],
        "permission"
      )
    );
    return WRITE_PERMISSIONS.has(asScalarString(answer?.permission).toLowerCase());
  } catch (error) {
    noteSuppressedError("git-pr-comments.permission", error, "probe");
    return undefined;
  }
}

/** The view fields `readPullRequestComments` needs from `readPullRequestView`. */
export const PULL_REQUEST_COMMENT_FIELDS = ["comments", "reviews"] as const;

/** Every comment by an account tied to the repository, oldest first; who may write is not asked yet. */
export async function readPullRequestComments(
  workspaceRoot: string,
  number: number,
  view: Record<string, unknown>
): Promise<PullRequestComment[]> {
  const lineComments = await ghJson(
    workspaceRoot,
    [
      "api",
      `repos/{owner}/{repo}/pulls/${number}/comments?per_page=100&sort=created&direction=desc`
    ],
    "pr-line-comments"
  );
  return teamComments({ comments: view.comments, reviews: view.reviews, lineComments });
}

/**
 * The comments of `all` that count and are not in `known`. `ids` is what the
 * next look passes as `known`; a comment whose author GitHub gave no answer
 * about is left out, so that look asks again.
 */
export async function newCommentsThatCount(
  workspaceRoot: string,
  all: readonly PullRequestComment[],
  known: ReadonlySet<string>
): Promise<{ counted: PullRequestComment[]; ids: string[] }> {
  const fresh = all.filter((comment) => !known.has(comment.id));
  const authors = [...new Set(fresh.map((comment) => comment.author))];
  const verdicts = new Map(
    await Promise.all(
      authors.map(async (login) => [login, await mayWrite(workspaceRoot, login)] as const)
    )
  );
  return {
    counted: fresh.filter((comment) => verdicts.get(comment.author) === true),
    ids: all
      .filter((comment) => known.has(comment.id) || verdicts.get(comment.author) !== undefined)
      .map((comment) => comment.id)
  };
}

/** The account `gh` is signed in with; undefined when GitHub gave no answer. */
async function signedInLogin(workspaceRoot: string): Promise<string | undefined> {
  try {
    return loginOf(await ghJson(workspaceRoot, ["api", "user"], "user"));
  } catch (error) {
    noteSuppressedError("git-pr-comments.signedIn", error, "probe");
    return undefined;
  }
}

/** `comments` without those written here: text this side wrote, under the signed-in account. */
export async function withoutOwnComments(
  workspaceRoot: string,
  comments: readonly PullRequestComment[],
  wroteText: (body: string) => boolean
): Promise<PullRequestComment[]> {
  const written = new Set(comments.filter((comment) => wroteText(comment.body)));
  if (written.size === 0) return [...comments];
  const login = await signedInLogin(workspaceRoot);
  return comments.filter((comment) => !written.has(comment) || comment.author !== login);
}

/** When the commit was made, as an ISO time. */
export async function readCommitTime(workspaceRoot: string, sha: string): Promise<string> {
  const answer = asRecord(
    await ghJson(
      workspaceRoot,
      ["api", `repos/{owner}/{repo}/commits/${encodeURIComponent(sha)}`],
      "commit"
    )
  );
  return asScalarString(asRecord(asRecord(answer?.commit)?.committer)?.date);
}
