/**
 * GitHub pull-request operations behind the `git` frontdoor (`pr_review`
 * domain: create / checks / ci_logs) and the read the git strip polls
 * (`readPullRequestStatus`). One `gh` wrapper and one check-rollup parser,
 * so the tool and the GUI never disagree about whether CI is green.
 */

import { asScalarString } from "../../utils/unknown-record.js";
import { GIT_NETWORK_CEILING_MS, gitDeadline } from "../../platform/learned-exec.js";
import { opClass } from "../../utils/learned-deadline.js";
import { unknownErrorMessage, noteSuppressedError } from "../../utils/unknown-error.js";
import { resolveCurrentBranch } from "../git-workflow-policy.js";
import { scaleToolBudget } from "../../utils/tool-call-context.js";
import { runHostProgram, type HostProgramOptions } from "../../workspace/host-git.js";
import { gitRead } from "./git-read.js";

/**
 * `gh` with a fixed argv on the host: it authenticates with the token in
 * ~/.config/gh / the keychain, which the shell sandbox denies to model-run code
 * by design (cache-paths.ts) — inside it every call failed as "not logged in".
 * These calls are not model code: a fixed program and subcommand, no shell,
 * model values only as option values (`assertGhValue`).
 */
export function ghExecFile(
  args: string[],
  options: Omit<HostProgramOptions, "env">
): Promise<{ stdout: string; stderr: string }> {
  return runHostProgram("gh", args, options);
}

/** A model-supplied value never becomes a `gh` flag. */
export function assertGhValue(value: string, label: string): string {
  if (value.startsWith("-")) throw new Error(`${label} must not start with "-".`);
  return value;
}

export type PullRequestCheckState = "none" | "pending" | "passing" | "failing";

export interface PullRequestCheckSummary {
  state: PullRequestCheckState;
  total: number;
  passed: number;
  failed: number;
  pending: number;
  /** Failed checks with the URL of their run/job (Actions log source). */
  failing: Array<{ name: string; url?: string }>;
}

export interface PullRequestStatus {
  number: number;
  url: string;
  title: string;
  state: "open" | "draft" | "merged" | "closed";
  branch: string;
  checks: PullRequestCheckSummary;
  /** It conflicts with its base branch; absent too while GitHub has not worked it out. */
  conflicted?: true;
}

const FAILED_CONCLUSIONS = new Set([
  "FAILURE",
  "TIMED_OUT",
  "CANCELLED",
  "ACTION_REQUIRED",
  "STARTUP_FAILURE",
  "ERROR"
]);
const PASSED_CONCLUSIONS = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);

/**
 * Summarize `statusCheckRollup` (CheckRun + StatusContext rows). A check is
 * pending until it has a conclusion; any failure makes the whole PR failing
 * even while others still run — that is the moment a fix is worth offering.
 */
export function summarizeCheckRollup(rollup: unknown): PullRequestCheckSummary {
  const rows = Array.isArray(rollup) ? rollup : [];
  const summary: PullRequestCheckSummary = {
    state: "none",
    total: 0,
    passed: 0,
    failed: 0,
    pending: 0,
    failing: []
  };
  for (const item of rows) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const name = asScalarString(row.name ?? row.context ?? row.workflowName, "check");
    const url =
      typeof row.detailsUrl === "string"
        ? row.detailsUrl
        : typeof row.targetUrl === "string"
          ? row.targetUrl
          : undefined;
    // StatusContext reports `state`; CheckRun reports `status` + `conclusion`.
    const conclusion = asScalarString(
      row.conclusion ?? (row.__typename === "StatusContext" ? row.state : "")
    ).toUpperCase();
    summary.total += 1;
    if (FAILED_CONCLUSIONS.has(conclusion)) {
      summary.failed += 1;
      summary.failing.push(url ? { name, url } : { name });
    } else if (PASSED_CONCLUSIONS.has(conclusion)) {
      summary.passed += 1;
    } else {
      summary.pending += 1;
    }
  }
  if (summary.total === 0) summary.state = "none";
  else if (summary.failed > 0) summary.state = "failing";
  else if (summary.pending > 0) summary.state = "pending";
  else summary.state = "passing";
  return summary;
}

export function normalizePullRequestState(
  state: unknown,
  isDraft: unknown
): PullRequestStatus["state"] {
  const value = asScalarString(state).toUpperCase();
  if (value === "MERGED") return "merged";
  if (value === "CLOSED") return "closed";
  return isDraft === true ? "draft" : "open";
}

export const PR_STATUS_FIELDS = "number,url,title,state,isDraft,headRefName,statusCheckRollup";

/** The status of a `gh --json` row that carries `PR_STATUS_FIELDS`. */
export function pullRequestStatusOf(payload: Record<string, unknown>): PullRequestStatus {
  return {
    number: Number(payload.number),
    url: asScalarString(payload.url),
    title: asScalarString(payload.title),
    state: normalizePullRequestState(payload.state, payload.isDraft),
    branch: asScalarString(payload.headRefName),
    checks: summarizeCheckRollup(payload.statusCheckRollup),
    ...(asScalarString(payload.mergeable) === "CONFLICTING" ? { conflicted: true as const } : {})
  };
}

function prRefArg(args: Record<string, unknown>): string[] {
  const raw = args.pr;
  if (typeof raw === "number" && Number.isFinite(raw)) return [String(raw)];
  if (typeof raw === "string" && raw.trim()) return [assertGhValue(raw.trim(), "pr")];
  return [];
}

/** "no pull requests found for branch" — the normal answer on a branch without a PR. */
function isNoPullRequestError(message: string): boolean {
  return /no (open )?pull requests? found/i.test(message);
}

/** The PR of `pr` (or the current branch), or null when the branch has none. */
export async function readPullRequestStatus(
  workspaceRoot: string,
  args: Record<string, unknown> = {}
): Promise<PullRequestStatus | null> {
  return (await readPullRequestView(workspaceRoot, args))?.status ?? null;
}

/** The status together with the raw `fields` the caller asks for beyond it, in one read. */
export async function readPullRequestView(
  workspaceRoot: string,
  args: Record<string, unknown>,
  fields: readonly string[] = []
): Promise<{ status: PullRequestStatus; payload: Record<string, unknown> } | null> {
  try {
    const { stdout } = await ghExecFile(
      [
        "pr",
        "view",
        ...prRefArg(args),
        "--json",
        [PR_STATUS_FIELDS, "mergeable", ...fields].join(",")
      ],
      {
        cwd: workspaceRoot,
        learn: {
          key: opClass("gh", "pr-view"),
          priorMs: 20_000,
          ceilingMs: GIT_NETWORK_CEILING_MS
        },
        maxBuffer: 2 * 1024 * 1024
      }
    );
    const payload = JSON.parse(stdout) as Record<string, unknown>;
    return { status: pullRequestStatusOf(payload), payload };
  } catch (error) {
    const message = unknownErrorMessage(error);
    if (isNoPullRequestError(message)) return null;
    throw error;
  }
}

async function hasUpstream(workspaceRoot: string): Promise<boolean> {
  try {
    await gitRead(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"], {
      cwd: workspaceRoot,
      learn: gitDeadline("rev-parse", 5000)
    });
    return true;
  } catch (error) {
    noteSuppressedError("git-pr-tools.hasUpstream", error, "probe");
    // `@{u}` fails exactly when the branch has no upstream.
    return false;
  }
}

export async function gitPrCreate(
  workspaceRoot: string,
  args: Record<string, unknown>
): Promise<string> {
  const title = typeof args.title === "string" ? args.title.trim() : "";
  if (!title) {
    return JSON.stringify({
      success: false,
      error: "pr_review create requires title (and usually body)."
    });
  }
  try {
    const branch = await resolveCurrentBranch(workspaceRoot);
    if (!(await hasUpstream(workspaceRoot))) {
      return JSON.stringify({
        success: false,
        error: `Branch ${branch} has no upstream yet. Push it first (git action=push, setUpstream=true), then create the PR.`
      });
    }
    const body = typeof args.body === "string" ? args.body : "";
    const ghArgs = ["pr", "create", "--title", title, "--body", body, "--head", branch];
    if (typeof args.base === "string" && args.base.trim())
      ghArgs.push("--base", assertGhValue(args.base.trim(), "base"));
    if (args.draft === true || args.draft === "true") ghArgs.push("--draft");
    const { stdout } = await ghExecFile(ghArgs, {
      cwd: workspaceRoot,
      learn: {
        key: opClass("gh", "pr-create"),
        priorMs: 60_000,
        ceilingMs: GIT_NETWORK_CEILING_MS
      },
      maxBuffer: 1024 * 1024
    });
    const url = stdout.trim().split("\n").filter(Boolean).pop() ?? "";
    return JSON.stringify({ success: true, url, branch, draft: ghArgs.includes("--draft") });
  } catch (error) {
    return JSON.stringify({
      success: false,
      error: `PR create failed: ${unknownErrorMessage(error)}. Ensure gh is installed and authenticated in this repository.`
    });
  }
}

export async function gitPrChecks(
  workspaceRoot: string,
  args: Record<string, unknown>
): Promise<string> {
  try {
    const status = await readPullRequestStatus(workspaceRoot, args);
    if (!status)
      return JSON.stringify({ success: true, pr: null, note: "No pull request for this branch." });
    return JSON.stringify({
      success: true,
      pr: status.number,
      url: status.url,
      state: status.state,
      checks: status.checks
    });
  } catch (error) {
    return JSON.stringify({
      success: false,
      error: `PR checks failed: ${unknownErrorMessage(error)}`
    });
  }
}

/** Actions run id from a check URL (`…/actions/runs/<id>/job/<job>`). */
export function actionsRunIdFromUrl(url: string | undefined): string | undefined {
  return url?.match(/\/actions\/runs\/(\d+)/)?.[1];
}

/** Log tail the model reads, for the default window; scaled to the live one. */
const CI_LOG_TAIL_CHARS = 12_000; // @provenance derived

/** Failed-step logs of the PR's failing Actions runs (tail-capped: the error is at the end). */
export async function gitPrCiLogs(
  workspaceRoot: string,
  args: Record<string, unknown>
): Promise<string> {
  try {
    const status = await readPullRequestStatus(workspaceRoot, args);
    if (!status)
      return JSON.stringify({ success: true, pr: null, note: "No pull request for this branch." });
    const runIds = [
      ...new Set(
        status.checks.failing
          .map((check) => actionsRunIdFromUrl(check.url))
          .filter((id): id is string => Boolean(id))
      )
    ];
    const budget = Math.floor(scaleToolBudget(CI_LOG_TAIL_CHARS) / Math.max(1, runIds.length));
    const runs: Array<{ runId: string; log?: string; error?: string }> = [];
    for (const runId of runIds.slice(0, 3)) {
      try {
        const { stdout } = await ghExecFile(["run", "view", runId, "--log-failed"], {
          cwd: workspaceRoot,
          learn: {
            key: opClass("gh", "run-view-log"),
            priorMs: 60_000,
            ceilingMs: GIT_NETWORK_CEILING_MS
          },
          maxBuffer: 16 * 1024 * 1024
        });
        runs.push({ runId, log: stdout.length > budget ? `…${stdout.slice(-budget)}` : stdout });
      } catch (error) {
        runs.push({ runId, error: unknownErrorMessage(error) });
      }
    }
    return JSON.stringify({
      success: true,
      pr: status.number,
      checks: status.checks,
      runs,
      ...(runIds.length === 0 && status.checks.failed > 0
        ? { note: "Failing checks are not GitHub Actions runs; open their URLs." }
        : {})
    });
  } catch (error) {
    return JSON.stringify({
      success: false,
      error: `CI log fetch failed: ${unknownErrorMessage(error)}`
    });
  }
}
