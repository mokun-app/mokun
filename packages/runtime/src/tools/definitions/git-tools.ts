import {
  GIT_LOCAL_CEILING_MS,
  GIT_NETWORK_CEILING_MS,
  gitDeadline,
  gitHookDeadline,
  harnessCutMs,
  upcomingDeadlineMs
} from "../../platform/learned-exec.js";
import {
  inferCommitMessageStyle,
  resolveCurrentBranch,
  validateBranchName,
  validateOperand
} from "../git-workflow-policy.js";
import { opClass, type LearnedDeadlineSpec } from "../../utils/learned-deadline.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import { isCredentialFilePath, isCredentialTemplateName } from "../../utils/redaction.js";
import { runHostProgram } from "../../workspace/host-git.js";
import { globalGitIdentityEnv } from "../host-git-identity.js";
import { normalizeSelector } from "../tool-selectors.js";
import {
  assertGhValue,
  execGitTool,
  ghExecFile,
  gitPrChecks,
  gitPrCiLogs,
  gitPrCreate
} from "./git-pr-tools.js";

/**
 * Last lines of a failed git command's output quoted in the error.
 * @provenance design
 */
const FAILURE_OUTPUT_TAIL_LINES = 20;

/**
 * Why a git call failed: git reports "nothing to commit", hook output and
 * rejected pushes on stdout while `error.message` carries only stderr, so the
 * tail of stdout rides along.
 */
function gitErrorDetail(error: unknown): string {
  const message = unknownErrorMessage(error, "Unknown git error");
  const tail = outputTail(error);
  return tail && !message.includes(tail) ? `${message}\n${tail}` : message;
}

function outputTail(error: unknown): string {
  const stdout = (error as { stdout?: unknown } | null)?.stdout;
  if (typeof stdout !== "string") return "";
  return stdout.trim().split("\n").slice(-FAILURE_OUTPUT_TAIL_LINES).join("\n");
}

/** The tip a ref points at, or "" when it does not exist. */
async function refTip(workspaceRoot: string, ref: string): Promise<string> {
  try {
    const { stdout } = await runHostProgram("git", ["rev-parse", "--verify", "-q", ref], {
      cwd: workspaceRoot,
      learn: gitDeadline("rev-parse", 5000)
    });
    return stdout.trim();
  } catch (error) {
    noteSuppressedError("git-tools.refTip", error, "probe");
    return "";
  }
}

/**
 * What the model is told when the harness killed a hook-running or remote git
 * call at its deadline: that it was the harness, after how long, and whether
 * the repository shows the operation as done (so it neither retries a commit
 * that exists nor assumes one that does not).
 */
function stoppedByHarness(afterMs: number, completed: boolean) {
  return { by: "harness" as const, afterMs, completed };
}

const commitDeadline = () => gitHookDeadline("commit", GIT_LOCAL_CEILING_MS);
const pushDeadline = () => gitHookDeadline("push", GIT_NETWORK_CEILING_MS);

/** After a cut the class waits longer: say so, or the model reads the cut as final. */
function retryWait(next: LearnedDeadlineSpec, cutMs: number): string {
  const nextMs = upcomingDeadlineMs(next);
  return nextMs > cutMs ? ` A retry waits up to ${nextMs} ms.` : "";
}

/** A folder without a repository is a fact about the folder, not a failed command. */
function noRepositoryResult() {
  return {
    success: false,
    error:
      "No git repository in this folder, so there is no status to show. Nothing is wrong with the tool: " +
      "run `git init` in the shell if the user wants version control here, otherwise skip git."
  };
}

export async function gitStatus(workspaceRoot: string) {
  try {
    let isRepo: string;
    try {
      ({ stdout: isRepo } = await execGitTool("git", ["rev-parse", "--is-inside-work-tree"], {
        cwd: workspaceRoot,
        learn: gitDeadline("rev-parse", 5000)
      }));
    } catch (error) {
      if (!/not a git repository/i.test(gitErrorDetail(error))) throw error;
      isRepo = "";
    }
    if (!isRepo.trim()) return JSON.stringify(noRepositoryResult());
    const [branch, stagedRaw, unstagedRaw, untrackedRaw] = await Promise.all([
      resolveCurrentBranch(workspaceRoot),
      execGitTool("git", ["diff", "--cached", "--name-only", "-z"], {
        cwd: workspaceRoot,
        maxBuffer: 512 * 1024
      }),
      execGitTool("git", ["diff", "--name-only", "-z"], {
        cwd: workspaceRoot,
        maxBuffer: 512 * 1024
      }),
      execGitTool("git", ["ls-files", "--others", "--exclude-standard", "-z"], {
        cwd: workspaceRoot,
        maxBuffer: 512 * 1024
      })
    ]);
    // NUL-separated: git quotes names with spaces or non-ASCII bytes on a line-based listing.
    const names = (raw: { stdout: string }) => raw.stdout.split("\0").filter(Boolean);
    const staged = names(stagedRaw);
    const unstaged = names(unstagedRaw);
    const untracked = names(untrackedRaw);
    return JSON.stringify({
      success: true,
      currentBranch: branch,
      staged,
      unstaged,
      untracked
    });
  } catch (error) {
    const msg = gitErrorDetail(error);
    return JSON.stringify({ success: false, error: `Git status failed: ${msg}` });
  }
}

/**
 * Changed credential files (dotenv, keys, key-store folders) the diff leaves
 * out: `workspace_read` asks the user before it shows one, so `git diff` must
 * not be the way around that question.
 */
async function changedCredentialFiles(
  workspaceRoot: string,
  mode: string[],
  fileArg: string[]
): Promise<string[]> {
  const { stdout } = await execGitTool("git", [...mode, "--name-only", "-z", ...fileArg], {
    cwd: workspaceRoot,
    maxBuffer: 512 * 1024
  });
  return stdout
    .split("\0")
    .filter(
      (name) =>
        name &&
        isCredentialFilePath(name) &&
        !isCredentialTemplateName(name.split("/").pop() ?? name)
    );
}

export async function gitDiff(workspaceRoot: string, args: Record<string, unknown>) {
  try {
    const fileArg = typeof args.file === "string" && args.file ? ["--", args.file] : [];
    // `--no-relative`: the listed names are repository-root paths whatever the user's config says.
    const mode = ["diff", "--no-relative", ...(args.staged === true ? ["--cached"] : [])];
    const omitted = await changedCredentialFiles(workspaceRoot, mode, fileArg);
    const scope = fileArg.length > 0 ? fileArg : omitted.length > 0 ? ["--", ":(top)"] : [];
    const pathspec = [...scope, ...omitted.map((name) => `:(top,exclude,literal)${name}`)];
    const { stdout } = await execGitTool("git", [...mode, "-U3", ...pathspec], {
      cwd: workspaceRoot,
      maxBuffer: 2 * 1024 * 1024
    });
    return JSON.stringify({
      success: true,
      diff: stdout.trim() || "(no changes)",
      changedFiles: fileArg.length > 0 ? (stdout.trim() ? 1 : 0) : undefined,
      ...(omitted.length > 0
        ? {
            omittedCredentialFiles: omitted,
            note: `${omitted.length} changed credential file(s) are not shown in this diff. Ask the user, or read one with workspace_read (which asks first).`
          }
        : {})
    });
  } catch (error) {
    const msg = gitErrorDetail(error);
    return JSON.stringify({ success: false, error: `Git diff failed: ${msg}` });
  }
}

/**
 * What a commit needs from git itself: `git var` fails exactly when no author
 * identity can be derived, so the check runs before anything is staged.
 */
const IDENTITY_MISSING =
  "git has no author identity here (user.name / user.email). Ask the user for the name and " +
  "e-mail address to commit as, then commit again with authorName and authorEmail — never " +
  "invent one. It is used for that commit only; no git config is written.";

/**
 * The identity the user gave for a commit (`authorName` / `authorEmail`), as
 * git's own variables: null unless both are there and the address has an `@`.
 */
export function authorIdentityEnv(args: Record<string, unknown>): Record<string, string> | null {
  const name = typeof args.authorName === "string" ? args.authorName.trim() : "";
  const email = typeof args.authorEmail === "string" ? args.authorEmail.trim() : "";
  if (!name || !email.includes("@")) return null;
  return {
    GIT_AUTHOR_NAME: name,
    GIT_AUTHOR_EMAIL: email,
    GIT_COMMITTER_NAME: name,
    GIT_COMMITTER_EMAIL: email
  };
}

/** git's own wording when author or committer cannot be derived. */
const IDENTITY_UNKNOWN_RE =
  /identity unknown|empty ident name|unable to auto-detect (?:email|name)/i;

async function identityResolves(workspaceRoot: string, env: Record<string, string>) {
  try {
    for (const variable of ["GIT_AUTHOR_IDENT", "GIT_COMMITTER_IDENT"]) {
      await runHostProgram("git", ["var", variable], {
        cwd: workspaceRoot,
        learn: gitDeadline("var", 5000),
        env
      });
    }
    return true;
  } catch (error) {
    noteSuppressedError("git-tools.gitCommit.identity", error, "probe");
    return false;
  }
}

/**
 * Env that gives the commit an identity: none when git already resolves one
 * (`{}`), the account's global `user.name` / `user.email` when the process
 * cannot see them, the identity the user gave for this commit, or null when
 * no identity exists anywhere.
 */
async function resolveCommitIdentity(
  workspaceRoot: string,
  args: Record<string, unknown>
): Promise<Record<string, string> | null> {
  if (await identityResolves(workspaceRoot, {})) return {};
  const recovered = await globalGitIdentityEnv(workspaceRoot);
  if (recovered && (await identityResolves(workspaceRoot, recovered))) return recovered;
  const given = authorIdentityEnv(args);
  return given && (await identityResolves(workspaceRoot, given)) ? given : null;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
    : [];
}

export async function gitCommit(workspaceRoot: string, args: Record<string, unknown>) {
  const message = typeof args.message === "string" ? args.message : "";
  let headBefore: string | undefined;
  try {
    if (!message) throw new Error("Commit requires 'message'");
    const identityEnv = await resolveCommitIdentity(workspaceRoot, args);
    if (!identityEnv) return JSON.stringify({ success: false, error: IDENTITY_MISSING });
    const paths = stringList(args.paths);
    if (paths.length > 0) {
      await runHostProgram("git", ["add", "--", ...paths], {
        cwd: workspaceRoot,
        learn: gitDeadline("add", 10_000)
      });
    } else if (args.stageAll === true) {
      await runHostProgram("git", ["add", "."], {
        cwd: workspaceRoot,
        learn: gitDeadline("add", 10_000)
      });
    }
    headBefore = await refTip(workspaceRoot, "HEAD");
    // With paths the commit holds exactly those, whatever else was staged before.
    const { stdout } = await runHostProgram(
      "git",
      ["commit", "-m", message, ...(paths.length > 0 ? ["--", ...paths] : [])],
      {
        cwd: workspaceRoot,
        learn: commitDeadline(),
        env: identityEnv
      }
    );
    return JSON.stringify({ success: true, message, output: stdout.trim() });
  } catch (error) {
    const cutMs = harnessCutMs(error);
    if (cutMs !== undefined && headBefore !== undefined) {
      const head = await refTip(workspaceRoot, "HEAD");
      const committed = head !== "" && head !== headBefore;
      const stopped = stoppedByHarness(cutMs, committed);
      if (committed) return JSON.stringify({ success: true, message, output: "", head, stopped });
      const hookOutput = outputTail(error);
      return JSON.stringify({
        success: false,
        error:
          `Git commit was stopped by the harness after ${cutMs} ms while a hook or git was still running; ` +
          `no commit was created.${retryWait(commitDeadline(), cutMs)}${hookOutput ? `\n${hookOutput}` : ""}`,
        stopped
      });
    }
    const msg = gitErrorDetail(error);
    if (IDENTITY_UNKNOWN_RE.test(msg))
      return JSON.stringify({ success: false, error: IDENTITY_MISSING });
    return JSON.stringify({ success: false, error: `Git commit failed: ${msg}` });
  }
}

export async function gitLog(workspaceRoot: string, args: Record<string, unknown>) {
  try {
    const maxCount = Math.min(
      Math.max(typeof args.maxCount === "number" ? args.maxCount : 20, 1),
      100
    );
    const fileArg = typeof args.file === "string" && args.file ? ["--", args.file] : [];
    const { stdout } = await execGitTool(
      "git",
      ["log", `--max-count=${maxCount}`, "--format=%H|%h|%an|%ad|%s", "--date=short", ...fileArg],
      { cwd: workspaceRoot, learn: gitDeadline("log", 10_000) }
    );
    const entries = stdout
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const parts = line.split("|");
        return {
          hash: parts[0] ?? "",
          shortHash: parts[1] ?? "",
          author: parts[2] ?? "",
          date: parts[3] ?? "",
          message: parts.slice(4).join("|")
        };
      });
    const messageStyleHint = inferCommitMessageStyle(entries);
    return JSON.stringify({
      success: true,
      entries,
      ...(messageStyleHint ? { messageStyleHint } : {})
    });
  } catch (error) {
    const msg = gitErrorDetail(error);
    return JSON.stringify({ success: false, error: `Git log failed: ${msg}` });
  }
}

export async function gitPush(workspaceRoot: string, args: Record<string, unknown>) {
  let pushed: { remote: string; branch: string } | undefined;
  try {
    const remote =
      typeof args.remote === "string" && args.remote.trim() ? args.remote.trim() : "origin";
    const branchArg = typeof args.branch === "string" ? args.branch.trim() : "";
    const setUpstream = args.setUpstream === true;
    // Both go into argv: a `+main` / `src:dst` refspec would force-push and an option would change the command.
    const invalid =
      validateOperand(remote, "remote") ?? (branchArg ? validateBranchName(branchArg) : null);
    if (invalid) return JSON.stringify({ success: false, error: invalid });
    // Always an explicit branch: with none, `push.default` would decide what leaves the machine.
    const branch = branchArg || (await resolveCurrentBranch(workspaceRoot));
    if (branch === "HEAD")
      return JSON.stringify({
        success: false,
        error: "HEAD is detached; pass the branch to push."
      });

    const pushArgs = ["push"];
    if (setUpstream) pushArgs.push("-u");
    pushArgs.push(remote, branch);
    pushed = { remote, branch };

    const { stdout, stderr } = await runHostProgram("git", pushArgs, {
      cwd: workspaceRoot,
      learn: pushDeadline(),
      maxBuffer: 512 * 1024
    });
    const output = (stdout + stderr).trim();
    return JSON.stringify({
      success: true,
      remote,
      branch,
      setUpstream,
      output: output || `Pushed ${branch} to ${remote}`
    });
  } catch (error) {
    const cutMs = harnessCutMs(error);
    if (cutMs !== undefined && pushed) {
      const tracking = await refTip(
        workspaceRoot,
        `refs/remotes/${pushed.remote}/${pushed.branch}`
      );
      const tip = await refTip(workspaceRoot, `refs/heads/${pushed.branch}`);
      const completed = tracking !== "" && tracking === tip;
      return JSON.stringify({
        success: completed,
        ...pushed,
        error: completed
          ? undefined
          : `Git push was stopped by the harness after ${cutMs} ms while a hook or the remote was still working; ` +
            `the remote-tracking ref does not show ${pushed.branch} as pushed.${retryWait(pushDeadline(), cutMs)}`,
        stopped: stoppedByHarness(cutMs, completed)
      });
    }
    const msg = gitErrorDetail(error);
    return JSON.stringify({ success: false, error: `Git push failed: ${msg}` });
  }
}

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
