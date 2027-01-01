/**
 * The one shell task manager per workspace, and what acts across them: which
 * running tasks a harness decision may see, and which a cancel, a conversation
 * end or a removed checkout kills.
 */

import path from "node:path";

import { isPathInsideOrSame } from "@mokun/core";
import { canonicalizeSandboxPath } from "../../sandbox/cache-paths.js";
import { linkedWorktreeCommonDir } from "../../sandbox/git-protected-paths.js";
import { SHELL_PROGRAMS } from "../../sandbox/shell/shell-string-carriers.js";
import { isShellTaskOfSession, isShellTaskOwnedBy } from "./shell-task-owner.js";
import { ShellTaskManager } from "./shell-task-manager.js";
import type { ShellTask, ShellTaskOrigin, ShellTaskStatus } from "./shell-task-types.js";

const shellManagers = new Map<string, ShellTaskManager>();

/** The manager of `workspaceRoot` if one exists; reads never create one. */
export function peekShellManager(workspaceRoot: string): ShellTaskManager | undefined {
  return shellManagers.get(workspaceRoot);
}

/** A running model-started task spawned without OS containment (an escalated command). */
export function isRunningTaskUnsandboxed(workspaceRoot: string, taskId: string): boolean {
  const task = peekShellManager(workspaceRoot)?.get(taskId);
  return task !== undefined && task.status === "running" && !task.containment && !task.interactive;
}

export function getShellManager(workspaceRoot: string): ShellTaskManager {
  const existing = shellManagers.get(workspaceRoot);
  if (existing) return existing;
  const manager = new ShellTaskManager(workspaceRoot);
  shellManagers.set(workspaceRoot, manager);
  repositoryOf(workspaceRoot);
  return manager;
}

const repositories = new Map<string, string>();

/** The git dir a folder and its linked worktrees share. Kept: a removed worktree's tasks still belong to it. */
function repositoryOf(workspaceRoot: string): string {
  const known = repositories.get(workspaceRoot);
  if (known) return known;
  const own = path.join(canonicalizeSandboxPath(workspaceRoot), ".git");
  const repository = linkedWorktreeCommonDir(workspaceRoot) ?? own;
  repositories.set(workspaceRoot, repository);
  return repository;
}

/**
 * `roots` and every other checkout of the same repositories that has run a command: chats of one
 * project work in its folder and in worktrees beside it, and what runs there is one list.
 */
export function shellRootsOfProject(roots: readonly string[]): string[] {
  const wanted = new Set(roots.map(repositoryOf));
  const beside = [...shellManagers.keys()].filter((root) => wanted.has(repositoryOf(root)));
  return [...new Set([...roots, ...beside])];
}

/**
 * Which running tasks a harness decision may act on. Every model-facing
 * consumer passes an owner scope: tasks of other orchestrators, sub-agents and
 * the user's inspector terminal are never listed.
 */
export interface RunningShellTaskFilter {
  limit?: number;
  origin?: ShellTaskOrigin;
  /** Only tasks started by this orchestrator (any submit). */
  orchestrator?: object;
  /** Only tasks started in this submit. */
  submit?: object;
  /** Only tasks the model holds as a background handle and has not engaged since. */
  unobservedBackgroundOnly?: boolean;
}

export function shellTaskMatchesFilter(task: ShellTask, filter: RunningShellTaskFilter): boolean {
  if (filter.origin && task.origin !== filter.origin) return false;
  if (filter.orchestrator && task.owner?.orchestrator !== filter.orchestrator) return false;
  if (filter.submit && task.owner?.submit !== filter.submit) return false;
  if (
    filter.unobservedBackgroundOnly &&
    (!task.backgrounded || task.modelObservedAt !== undefined)
  ) {
    return false;
  }
  return true;
}

/**
 * Running background tasks (newest first) for final-turn / recovery steering.
 * Filters BEFORE limiting, so an older running server is never hidden behind a
 * burst of finished quick commands.
 */
export function listRunningShellTasks(
  workspaceRoot: string,
  filter: RunningShellTaskFilter = {}
): Array<{ id: string; command?: string; status: ShellTaskStatus; origin: ShellTaskOrigin }> {
  return getShellManager(workspaceRoot)
    .list(Number.MAX_SAFE_INTEGER)
    .filter((task) => task.status === "running")
    .filter((task) => shellTaskMatchesFilter(task, filter))
    .slice(0, filter.limit ?? 5)
    .map(({ id, command, status, origin }) => ({ id, command, status, origin }));
}

/** What a conversation started at or after `since` and still runs in the background, oldest first. */
export function backgroundCommandsSince(sessionId: string, since: number): string[] {
  return [...shellManagers.values()]
    .flatMap((manager) => manager.list(Number.MAX_SAFE_INTEGER))
    .filter((task) => task.status === "running" && task.backgrounded && task.startedAt >= since)
    .filter((task) => isShellTaskOfSession(task, sessionId))
    .sort((a, b) => a.startedAt - b.startedAt)
    .map((task) => task.command);
}

/**
 * Whether any workspace has a command running that a conversation started. The user's
 * inspector terminal does not count: it belongs to the client that shows it. `awaited`:
 * only commands still in their foreground wait, never a background handle (a dev server).
 */
export function anyShellTaskRunning(only?: "awaited"): boolean {
  return [...shellManagers.values()].some((manager) =>
    manager
      .list(Number.MAX_SAFE_INTEGER)
      .some(
        (task) =>
          task.status === "running" &&
          task.origin !== "inspector" &&
          !(only === "awaited" && task.backgrounded)
      )
  );
}

export interface RunningBesideChats {
  kind: "command" | "terminal";
  name: string;
}

/**
 * What runs beside the chats in any workspace, oldest first: the commands a conversation left in
 * the background, and the program in front in each of the user's terminals (a shell waiting at
 * its prompt runs nothing).
 */
export function runningBesideChats(): RunningBesideChats[] {
  return [...shellManagers.values()]
    .flatMap((manager) => manager.list(Number.MAX_SAFE_INTEGER))
    .filter((task) => task.status === "running")
    .sort((a, b) => a.startedAt - b.startedAt)
    .flatMap((task): RunningBesideChats[] => {
      if (!task.interactive) {
        return task.backgrounded ? [{ kind: "command", name: task.command }] : [];
      }
      const name = task.pty?.foreground?.() ?? task.command;
      return name === task.command || SHELL_PROGRAMS.has(name) ? [] : [{ kind: "terminal", name }];
    });
}

/**
 * Kill every running background shell task across all workspaces and remove
 * their on-disk artifacts. Call on agent cancel and on process shutdown so
 * detached dev servers / installs don't outlive the session.
 * Returns the number of tasks that were killed.
 */
export function killAllShellTasks(): number {
  let killed = 0;
  for (const manager of shellManagers.values()) {
    killed += manager.killAll();
  }
  return killed;
}

export function killAllShellTasksForWorkspace(workspaceRoot: string): number {
  return getShellManager(workspaceRoot).killAll();
}

/**
 * Run cancel (Stop, or a new message superseding the run): kill the commands
 * `orchestrator`'s model and sub-agents are still waiting on in the foreground.
 * A task the model holds as a background handle lives until its conversation
 * ends (`killShellTasksOfSession`) or the runtime shuts down. The user's
 * inspector terminal and other chats' tasks never match.
 */
export function killInFlightShellTasksOwnedBy(workspaceRoot: string, orchestrator: object): number {
  return getShellManager(workspaceRoot).killWhere(
    (task) => !task.backgrounded && isShellTaskOwnedBy(task, orchestrator)
  );
}

/**
 * Conversation end (deleted, or the runtime shutting it down): kill every
 * model task of `sessionId` in any workspace. Keyed by session, not by
 * orchestrator — a conversation may have been served by several orchestrators,
 * and a chat released while idle leaves its tasks behind with none.
 */
export function killShellTasksOfSession(sessionId: string): number {
  let killed = 0;
  for (const manager of shellManagers.values()) {
    killed += manager.killWhere((task) => isShellTaskOfSession(task, sessionId));
  }
  return killed;
}

/**
 * A checkout is removed (a discarded worktree): kill the model's running tasks
 * started inside it, so a dev server never outlives its folder. The user's
 * inspector terminal is left alone.
 */
export function killShellTasksInside(folder: string): number {
  let killed = 0;
  for (const manager of shellManagers.values()) {
    killed += manager.killWhere(
      (task) => task.origin !== "inspector" && isPathInsideOrSame(folder, task.cwd)
    );
  }
  return killed;
}
