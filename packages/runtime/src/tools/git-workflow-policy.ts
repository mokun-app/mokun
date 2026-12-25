/**
 * Git workflow policy — worktree paths, commit-style hints.
 *
 * Shared by git tool handlers and prompt guidance. One plane for rules
 * that would otherwise scatter across handlers and shell regex tables.
 */

import path from "node:path";
import { gitDeadline } from "../platform/learned-exec.js";
import { runContainedExecFile } from "../sandbox/run-user-command.js";
import type { LearnedDeadlineSpec } from "../utils/learned-deadline.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { HOST_GIT_LOCALE_ENV, hostGitToolArgs } from "../workspace/host-git.js";
import { validateSandbox } from "../workspace/guards.js";

function execFile(
  file: string,
  args: string[],
  options: {
    cwd: string;
    timeout?: number;
    maxBuffer?: number;
    /** A learned deadline instead of the fixed `timeout`. */
    learn?: LearnedDeadlineSpec;
  }
): Promise<{ stdout: string; stderr: string }> {
  return runContainedExecFile(file, file === "git" ? hostGitToolArgs(args) : args, {
    ...options,
    extraEnv: HOST_GIT_LOCALE_ENV,
    fullNetwork: true
  });
}

const CONVENTIONAL_COMMIT_RE =
  /^(build|chore|ci|docs|feat|fix|perf|refactor|revert|style|test)(\([a-z0-9._-]+\))?!?:\s/i;

export interface WorktreePathVerdict {
  ok: boolean;
  resolved?: string;
  error?: string;
}

/** The checked-out branch, also before its first commit; `HEAD` when detached. */
export async function resolveCurrentBranch(workspaceRoot: string): Promise<string> {
  try {
    const { stdout } = await execFile("git", ["symbolic-ref", "--short", "--quiet", "HEAD"], {
      cwd: workspaceRoot,
      learn: gitDeadline("rev-parse", 5000)
    });
    return stdout.trim() || "HEAD";
  } catch (error) {
    noteSuppressedError("git-workflow-policy.resolveCurrentBranch", error, "probe");
    return "HEAD";
  }
}

/** Worktrees must live inside the repo (`.mokun/worktrees/` is the usual slot). */
export function resolveWorktreePath(workspaceRoot: string, rawPath: string): WorktreePathVerdict {
  const trimmed = rawPath.trim();
  if (!trimmed) {
    return { ok: false, error: "worktree path is required" };
  }
  if (path.isAbsolute(trimmed)) {
    return { ok: false, error: "worktree path must be workspace-relative" };
  }
  const root = path.resolve(workspaceRoot);
  const resolved = path.resolve(root, trimmed);
  try {
    // Canonical identity: a symlinked directory inside the repo cannot lead the worktree out of it.
    validateSandbox(root, resolved);
  } catch (error) {
    noteSuppressedError("git-workflow-policy.resolveWorktreePath", error, "probe");
    return { ok: false, error: "worktree path must stay inside the repository" };
  }
  return { ok: true, resolved };
}

/** Infer commit message conventions from recent subjects (prompt + git log hint). */
export function inferCommitMessageStyle(entries: Array<{ message: string }>): string | null {
  if (entries.length === 0) return null;
  const sample = entries
    .slice(0, 12)
    .map((e) => e.message.trim())
    .filter(Boolean);
  if (sample.length === 0) return null;

  const conventional = sample.filter((m) => CONVENTIONAL_COMMIT_RE.test(m)).length;
  if (conventional >= Math.ceil(sample.length * 0.5)) {
    return "Conventional commits (type(scope): subject) — match recent subjects in the git log.";
  }

  const withIssue = sample.filter((m) => /#\d+/.test(m)).length;
  if (withIssue >= Math.ceil(sample.length * 0.4)) {
    return "Include issue references (#123) like recent commits in the git log.";
  }

  return "Mirror tone and length of recent git log subjects before writing commit messages.";
}

export function parseWorktreeListPorcelain(raw: string): Array<{
  path: string;
  head?: string;
  branch?: string;
  bare?: boolean;
  locked?: boolean;
}> {
  const blocks = raw.split(/\n(?=worktree )/u).filter(Boolean);
  const out: Array<{
    path: string;
    head?: string;
    branch?: string;
    bare?: boolean;
    locked?: boolean;
  }> = [];

  for (const block of blocks) {
    const lines = block.trim().split("\n");
    let entryPath = "";
    let head: string | undefined;
    let branch: string | undefined;
    let bare = false;
    let locked = false;
    for (const line of lines) {
      if (line.startsWith("worktree ")) entryPath = line.slice("worktree ".length).trim();
      else if (line.startsWith("HEAD ")) head = line.slice("HEAD ".length).trim();
      else if (line.startsWith("branch ")) branch = line.slice("branch ".length).trim();
      else if (line === "bare") bare = true;
      else if (line.startsWith("locked")) locked = true;
    }
    if (entryPath) {
      out.push({
        path: entryPath,
        ...(head ? { head } : {}),
        ...(branch ? { branch } : {}),
        ...(bare ? { bare } : {}),
        ...(locked ? { locked } : {})
      });
    }
  }
  return out;
}

/**
 * A branch operand must be a ref name, never an option or a pathspec: `-f`
 * would become `git checkout -f` (discard every local change) and `.` would
 * become `git checkout .` (the same, for the whole tree).
 */
export function validateBranchName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "branch name is empty";
  if (trimmed.startsWith("-")) return `invalid branch name "${trimmed}" (starts with "-")`;
  // A leading "+" makes a push refspec a force push.
  if (trimmed.startsWith("+")) return `invalid branch name "${trimmed}" (starts with "+")`;
  if (
    /[\s~^:?*[\\\x00-\x1f\x7f]/.test(trimmed) ||
    trimmed.includes("..") ||
    trimmed.includes("@{")
  ) {
    return `invalid branch name "${trimmed}"`;
  }
  if (trimmed === "." || trimmed === "@" || trimmed.endsWith("/") || trimmed.endsWith(".lock")) {
    return `invalid branch name "${trimmed}"`;
  }
  return null;
}

/**
 * A remote name or a revision operand (`HEAD~1`, `origin/main^`) may use
 * revision syntax, but must never parse as an option: `--receive-pack=<cmd>`
 * would run a program, `--force` / `--delete` change what a push does.
 */
export function validateOperand(value: string, label: string): string | null {
  const trimmed = value.trim();
  if (trimmed.startsWith("-")) return `invalid ${label} "${trimmed}" (starts with "-")`;
  if (/[\s\x00-\x1f\x7f]/.test(trimmed)) return `invalid ${label} "${trimmed}"`;
  return null;
}
