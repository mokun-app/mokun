/**
 * Session ↔ git worktree binding.
 *
 * One mechanism for worktree-per-session: where the checkout lies and which
 * workspace a session works in, shared by session create and GUI sidebar metadata.
 */

import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { execFileLearned, gitDeadline } from "../platform/learned-exec.js";
import {
  defaultWorktreeBranch,
  sessionWorktreeName,
  sessionWorktreesDir
} from "./session-worktree-homes.js";
import type { WorktreeStart } from "./git/git-pr-branch.js";
import { linkDependencyDirs } from "./worktree-dependency-links.js";
import { opClass } from "../utils/learned-deadline.js";
import { hostGitLearned } from "../workspace/host-git.js";
import { getShellSandboxRuntimeConfig, isOsShellSandboxActive } from "../sandbox/index.js";
import { venvExecutable } from "../platform/venv-paths.js";
import { normalizeSessionWorkspaceRoot } from "./workspace-write/session-workspace-scope.js";
import { unknownErrorMessage, noteSuppressedError } from "../utils/unknown-error.js";

export interface SessionWorktreeBinding {
  /** Main repository root (project identity / listSessions scope). */
  repoRoot: string;
  /** Absolute path to the bound worktree checkout. */
  worktreePath: string;
  /** Branch checked out in the worktree. */
  gitBranch: string;
}

/** The part of a stored session that says where its files live. */
export interface SessionWorktreeFields {
  workspaceRoot?: string;
  repoRoot?: string;
  worktreePath?: string;
  gitBranch?: string;
}

/** Effective cwd for tools, checkpoints, and orchestrator bootstrap. */
export function resolveSessionEffectiveWorkspace(
  session: SessionWorktreeFields | null | undefined
): string | undefined {
  const worktree = session?.worktreePath?.trim();
  if (worktree) return path.resolve(worktree);
  const root = session?.workspaceRoot?.trim();
  if (root) return path.resolve(root);
  return undefined;
}

/** Repo root for cross-session conflict keys and git operations. */
export function resolveSessionRepoRoot(
  session: SessionWorktreeFields | null | undefined
): string | undefined {
  const repo = session?.repoRoot?.trim() || session?.workspaceRoot?.trim();
  return repo ? normalizeSessionWorkspaceRoot(repo) : undefined;
}

export async function isGitRepository(workspaceRoot: string): Promise<boolean> {
  try {
    await hostGitLearned(
      ["rev-parse", "--git-dir"],
      { cwd: workspaceRoot },
      gitDeadline("rev-parse", 5000)
    );
    return true;
  } catch (error) {
    noteSuppressedError("session-worktree.isGitRepository", error, "probe");
    return false;
  }
}

/**
 * A user-typed branch reaches `git worktree add -b <branch>` as an argv item:
 * a leading `-` would parse as an option, so it is refused before git's own
 * ref-name rules (`check-ref-format --branch`) run.
 */
export async function validateWorktreeBranchName(branch: string): Promise<string | undefined> {
  if (!branch || branch.startsWith("-")) return `Invalid branch name: ${branch || "(empty)"}`;
  try {
    await hostGitLearned(
      ["check-ref-format", "--branch", branch],
      {},
      gitDeadline("check-ref-format", 5_000)
    );
    return undefined;
  } catch {
    return `Invalid branch name: ${branch}`;
  }
}

/**
 * Create a fresh worktree for a session, with the project's installed
 * dependencies linked in. It starts from the project's HEAD, or from `start`.
 */
export async function createSessionWorktree(
  repoRoot: string,
  sessionId: string,
  branchName?: string,
  start?: WorktreeStart
): Promise<SessionWorktreeBinding | { error: string }> {
  const root = path.resolve(repoRoot);
  if (!(await isGitRepository(root))) {
    return { error: "Workspace is not a git repository — worktree sessions require git." };
  }

  const gitBranch = (branchName?.trim() || defaultWorktreeBranch(sessionId)).replace(/\s+/g, "-");
  const branchError = await validateWorktreeBranchName(gitBranch);
  if (branchError) return { error: branchError };
  const home = sessionWorktreesDir(root);
  const worktreePath = path.join(home, sessionWorktreeName(sessionId));

  try {
    mkdirSync(home, { recursive: true });
    await hostGitLearned(
      ["worktree", "add", "-b", gitBranch, worktreePath, ...(start ? [start.commit] : [])],
      { cwd: root },
      gitDeadline("worktree-add", 60_000)
    );
    for (const [key, value] of start?.branchConfig ?? []) {
      await hostGitLearned(
        ["config", `branch.${gitBranch}.${key}`, value],
        { cwd: root },
        gitDeadline("config", 5_000)
      );
    }
  } catch (error) {
    const msg = unknownErrorMessage(error);
    if (existsSync(worktreePath)) {
      return {
        error: `Worktree already exists (${worktreePath}). Remove it (git worktree remove) or pick another session. ${msg}`
      };
    }
    return { error: `Failed to create worktree: ${msg}` };
  }

  linkDependencyDirs(root, worktreePath, { ownFolder: true });
  return { repoRoot: root, worktreePath, gitBranch };
}

/** One-line git fact for WORKSPACE: summary injection (session start / refresh). */
export async function describeGitWorkspaceLine(workspaceRoot: string): Promise<string> {
  if (!(await isGitRepository(workspaceRoot))) {
    return "git: not a repository (git status / commit unavailable)";
  }
  try {
    const { stdout: branch } = await hostGitLearned(
      ["rev-parse", "--abbrev-ref", "HEAD"],
      { cwd: workspaceRoot },
      gitDeadline("rev-parse", 5000)
    );
    const { stdout: porcelain } = await hostGitLearned(
      ["status", "--porcelain"],
      { cwd: workspaceRoot },
      gitDeadline("status", 5000)
    );
    const changed = porcelain
      .trim()
      .split("\n")
      .filter((line) => line.length > 0).length;
    const treeState = changed > 0 ? `${changed} changed file(s)` : "clean";
    return `git: repository (branch: ${branch.trim()}, working tree: ${treeState})`;
  } catch (error) {
    noteSuppressedError("session-worktree.describeGitWorkspaceLine", error, "probe");
    return "git: repository";
  }
}

/** Virtualenv folders a Python project keeps at its root, in the order tools look for them. */
const PROJECT_VENV_DIRS = [".venv", "venv"] as const;

/**
 * The project's own Python interpreter, when its root holds a virtualenv — a
 * disk fact. The tree listing hides these folders, and the system `python3`
 * usually lacks the project's packages (no pytest, no package itself).
 */
export function describePythonEnvLine(workspaceRoot: string): string | undefined {
  const dir = PROJECT_VENV_DIRS.find((name) =>
    existsSync(path.join(workspaceRoot, venvExecutable(name, "python")))
  );
  if (!dir) return undefined;
  return `python: project virtualenv \`${dir}/\` (interpreter \`${venvExecutable(dir, "python")}\`)`;
}

/** Cheap Xcode toolchain fact — disk/env only, no product seeding. */
export async function describeXcodeToolchainLine(): Promise<string> {
  try {
    const { stdout } = await execFileLearned(
      "xcodebuild",
      ["-version"],
      {},
      // Cap: a wedged toolchain may delay the session-start fact line by this much.
      { key: opClass("xcodebuild", "version"), priorMs: 4000, ceilingMs: 15_000 }
    );
    const firstLine = stdout.trim().split("\n")[0] ?? "available";
    return `xcode: ${firstLine}`;
  } catch (error) {
    noteSuppressedError("session-worktree.describeXcodeToolchainLine", error, "probe");
    return "xcode: not available (xcodebuild missing or no Xcode install)";
  }
}

/**
 * The shell sandbox fact for the workspace summary, read from the same
 * resolver the spawn plan and the permission plane use (`isOsShellSandboxActive`
 * and the runtime config), never from env alone. A setting changed mid-chat
 * reaches the model through the next shell result's own denial note; the line
 * says so rather than rewriting the cached prefix.
 */
export function describeHarnessSandboxLine(): string {
  const config = getShellSandboxRuntimeConfig();
  if (config.mode === "off") {
    return "sandbox: os shell sandbox off (full host access unless tool policy blocks)";
  }
  if (!isOsShellSandboxActive()) {
    return `sandbox: os shell sandbox ${config.mode} but no containment helper is available here (commands run uncontained)`;
  }
  const network = config.fullNetwork
    ? "full network allowed"
    : "network limited to package registries, after the user allowed downloads";
  const files =
    config.filesystem === "read-only"
      ? "workspace read-only"
      : "writes stay in the workspace and caches";
  const reads = "the user's folders outside the project open only after the user is asked";
  return `sandbox: os shell sandbox on (${network}; ${files}; ${reads}); a shell result reporting an OS sandbox denial is authoritative if settings changed since`;
}
