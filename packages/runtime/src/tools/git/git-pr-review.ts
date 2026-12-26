/** The `git pr_review` operations: dispatch to the pull-request calls, and fetching review comments. */

import { GIT_NETWORK_CEILING_MS } from "../../platform/learned-exec.js";
import { opClass } from "../../utils/learned-deadline.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { normalizeSelector } from "../tool-selectors.js";
import {
  assertGhValue,
  ghExecFile,
  gitPrChecks,
  gitPrCiLogs,
  gitPrCreate
} from "./git-pr-tools.js";

export async function gitPrReview(workspaceRoot: string, args: Record<string, unknown>) {
  try {
    // Same selector normalization as the effect registry (tool-selectors).
    const action = normalizeSelector(args.action);
    if (action === "create") return gitPrCreate(workspaceRoot, args);
    if (action === "checks") return gitPrChecks(workspaceRoot, args);
    if (action === "ci_logs") return gitPrCiLogs(workspaceRoot, args);
    if (action !== "fetch_comments") {
      return JSON.stringify({
        success: false,
        error:
          'git pr_review requires operation "fetch_comments", "create", "checks", or "ci_logs".'
      });
    }
    const prRaw = args.pr;
    const prRef =
      typeof prRaw === "number"
        ? String(prRaw)
        : typeof prRaw === "string" && prRaw.trim()
          ? prRaw.trim()
          : "";
    // No ref = the current branch's PR (gh's own default).
    const { stdout } = await ghExecFile(
      [
        "pr",
        "view",
        ...(prRef ? [assertGhValue(prRef, "pr")] : []),
        "--json",
        "url,title,number,body,comments,reviews,reviewDecision,statusCheckRollup"
      ],
      {
        cwd: workspaceRoot,
        learn: {
          key: opClass("gh", "pr-comments"),
          priorMs: 30_000,
          ceilingMs: GIT_NETWORK_CEILING_MS
        },
        maxBuffer: 2 * 1024 * 1024
      }
    );
    const payload = JSON.parse(stdout) as Record<string, unknown>;
    const comments = normalizeGhComments(payload);
    return JSON.stringify({
      success: true,
      url: payload.url,
      title: payload.title,
      number: payload.number,
      reviewDecision: payload.reviewDecision,
      comments,
      commentCount: comments.length
    });
  } catch (error) {
    const msg = unknownErrorMessage(error, "Unknown gh error");
    return JSON.stringify({
      success: false,
      error: `PR review fetch failed: ${msg}. Ensure gh is installed and authenticated in this repository.`
    });
  }
}

function normalizeGhComments(payload: Record<string, unknown>): Array<{
  author: string;
  body: string;
  createdAt?: string;
  path?: string;
  line?: number;
  kind: "comment" | "review";
}> {
  const out: Array<{
    author: string;
    body: string;
    createdAt?: string;
    path?: string;
    line?: number;
    kind: "comment" | "review";
  }> = [];

  const issueComments = payload.comments;
  if (Array.isArray(issueComments)) {
    for (const item of issueComments) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const author =
        typeof row.author === "object" && row.author && "login" in row.author
          ? String((row.author as { login?: string }).login ?? "unknown")
          : "unknown";
      const body = typeof row.body === "string" ? row.body.trim() : "";
      if (!body) continue;
      out.push({
        author,
        body,
        ...(typeof row.createdAt === "string" ? { createdAt: row.createdAt } : {}),
        kind: "comment"
      });
    }
  }

  const reviews = payload.reviews;
  if (Array.isArray(reviews)) {
    for (const item of reviews) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const author =
        typeof row.author === "object" && row.author && "login" in row.author
          ? String((row.author as { login?: string }).login ?? "unknown")
          : "unknown";
      const body = typeof row.body === "string" ? row.body.trim() : "";
      const state = typeof row.state === "string" ? row.state : "";
      const merged = body || (state ? `[${state}]` : "");
      if (!merged) continue;
      out.push({
        author,
        body: merged,
        ...(typeof row.submittedAt === "string" ? { createdAt: row.submittedAt } : {}),
        kind: "review"
      });
    }
  }

  return out;
}
