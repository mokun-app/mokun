import {
  GIT_NETWORK_CEILING_MS,
  gitDeadline,
  gitHookDeadline,
  harnessCutMs
} from "../../platform/learned-exec.js";
import {
  inferCommitMessageStyle,
  resolveCurrentBranch,
  validateBranchName,
  validateOperand
} from "../git-workflow-policy.js";
import { isCredentialFilePath, isCredentialTemplateName } from "../../utils/redaction.js";
import { runHostProgram } from "../../workspace/host-git.js";
import { gitErrorDetail, refTip, retryWait, stoppedByHarness } from "./git-failure.js";
import { execGitTool } from "./git-pr-tools.js";

const pushDeadline = () => gitHookDeadline("push", GIT_NETWORK_CEILING_MS);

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
