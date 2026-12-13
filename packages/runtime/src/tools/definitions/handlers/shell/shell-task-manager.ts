import { observeShellRun } from "./shell-startup-wait.js";
import { rmSync } from "node:fs";
import path from "node:path";
import { isPathInsideOrSame } from "@mokun/core";
import { killProcessGroup } from "../../../../platform/process-group.js";
import { isPtyAvailable } from "./shell-pty.js";
import { shouldUseFileBackedShell, isSpawnBadFileDescriptor } from "./shell-spawn.js";
import {
  launchFileBackedTask,
  launchInteractiveShell,
  launchPipeTask,
  launchPtyTask,
  refreshFileBackedTask,
  refusedLaunchTask,
  type ShellLaunchHost
} from "./shell-task-launch.js";
import { WithheldLaunchRefusal } from "../../../shell-sandbox/spawn-plan-seatbelt.js";
import { notifyShellOutput, waitForShellChange } from "./shell-output-wait.js";
import { shellOutputTotalChars } from "./shell-output-window.js";
import { resizeShellTask, writeShellTaskInput } from "./shell-task-io.js";
import { isShellTaskOfSession, isShellTaskOwnedBy } from "./shell-task-owner.js";
import type {
  ShellStartOptions,
  ShellTask,
  ShellTaskOrigin,
  ShellTaskSettledHandler,
  ShellTaskStatus
} from "./shell-task-types.js";
import { noteSuppressedError } from "../../../../utils/unknown-error.js";

export type {
  ShellStartOptions,
  ShellTask,
  ShellTaskOrigin,
  ShellTaskSettledHandler,
  ShellTaskStatus
} from "./shell-task-types.js";

export class ShellTaskManager {
  private readonly tasks = new Map<string, ShellTask>();
  private readonly order: string[] = [];
  private readonly MAX_TASKS = 200; // @provenance cap
  /** Hard cap on simultaneously RUNNING background tasks. We never silently
   *  drop a live process (that would leak it), so instead we refuse to start
   *  new ones past this bound and tell the agent to kill stale tasks.
   * @provenance cap
   */
  private readonly MAX_RUNNING_TASKS = 50;
  private readonly TASK_TTL_MS = 60 * 60 * 1000;
  private onSettled: ShellTaskSettledHandler | null = null;
  private readonly settledNotified = new Set<string>();
  private readonly settleWaiters = new Map<string, ShellTaskSettledHandler[]>();
  private readonly launchHost: ShellLaunchHost;

  constructor(workspaceRoot: string) {
    this.launchHost = {
      workspaceRoot,
      register: (task) => this.upsertTask(task),
      notifySettled: (task) => this.notifySettled(task),
      killProcess: (task) => this.killTaskProcess(task),
      removeArtifacts: (task) => this.removeTaskArtifacts(task)
    };
  }

  /**
   * Notify when a background task leaves `running` (completed / failed /
   * killed / error). Fire-and-forget — handlers must not throw. Idempotent
   * per task id (file-backed refresh + close can both observe settle).
   */
  setOnSettled(handler: ShellTaskSettledHandler | null): void {
    this.onSettled = handler;
  }

  /**
   * Run `handler` once when this task leaves `running` — at once when it
   * already has. False for an unknown task. Independent of `setOnSettled`.
   */
  whenSettled(taskId: string, handler: ShellTaskSettledHandler): boolean {
    const task = this.tasks.get(taskId);
    if (!task) return false;
    if (task.status !== "running") {
      handler(task);
      return true;
    }
    this.settleWaiters.set(taskId, [...(this.settleWaiters.get(taskId) ?? []), handler]);
    return true;
  }

  private notifySettled(task: ShellTask): void {
    if (task.status === "running") return;
    notifyShellOutput(task);
    if (this.settledNotified.has(task.id)) return;
    this.settledNotified.add(task.id);
    observeShellRun(task, this.launchHost.workspaceRoot);
    for (const waiter of this.settleWaiters.get(task.id) ?? []) {
      try {
        waiter(task);
      } catch (error) {
        console.warn("[shell] settle waiter failed:", error);
      }
    }
    this.settleWaiters.delete(task.id);
    const handler = this.onSettled;
    if (!handler) return;
    try {
      handler(task);
    } catch (error) {
      // never break the shell lifecycle on a notify sink
      noteSuppressedError("shell-task-manager.notifySettled", error);
    }
  }

  private countRunning(): number {
    let n = 0;
    for (const task of this.tasks.values()) {
      if (task.status === "running") n++;
    }
    return n;
  }

  /** True when too many background tasks are already running. */
  runningLimitReached(): boolean {
    return this.countRunning() >= this.MAX_RUNNING_TASKS;
  }

  /** Remove on-disk artifacts (output.log + exit-code dir) for file-backed
   *  tasks. Idempotent — safe to call repeatedly. */
  private removeTaskArtifacts(task: ShellTask): void {
    if (task.transport !== "file" || !task.outputPath) return;
    try {
      rmSync(path.dirname(task.outputPath), { recursive: true, force: true });
    } catch (error) {
      noteSuppressedError("shell-task-manager.removeTaskArtifacts", error);
    }
  }

  private upsertTask(task: ShellTask): void {
    if (!this.tasks.has(task.id)) this.order.push(task.id);
    this.tasks.set(task.id, task);
    this.evictIfNeeded();
  }

  /**
   * Evict oldest TERMINAL tasks once we exceed MAX_TASKS, deleting their on-disk
   * artifacts. Running tasks are always retained — dropping them from tracking
   * would orphan their process handles and stdout/stderr listeners (a leak).
   */
  private evictIfNeeded(): void {
    if (this.order.length <= this.MAX_TASKS) return;
    let overflow = this.order.length - this.MAX_TASKS;
    const survivors: string[] = [];
    for (const id of this.order) {
      const task = this.tasks.get(id);
      if (!task) continue; // already gone — drop the dangling id
      if (overflow > 0 && task.status !== "running") {
        this.removeTaskArtifacts(task);
        this.tasks.delete(id);
        overflow--;
        continue;
      }
      survivors.push(id);
    }
    this.order.splice(0, this.order.length, ...survivors);
  }

  private cleanupExpired(): void {
    const now = Date.now();
    for (const id of [...this.order]) {
      const task = this.tasks.get(id);
      if (!task) continue;
      if (task.status === "running") continue;
      const endedAt = task.endedAt ?? task.startedAt;
      if (now - endedAt > this.TASK_TTL_MS) {
        this.removeTaskArtifacts(task);
        this.tasks.delete(id);
        const idx = this.order.indexOf(id);
        if (idx >= 0) this.order.splice(idx, 1);
      }
    }
  }

  /** Kill every running task and remove its artifacts. Used on process shutdown. */
  killAll(): number {
    return this.killWhere(() => true);
  }

  /** Kill the running tasks matching `predicate` and remove their artifacts. */
  killWhere(predicate: (task: ShellTask) => boolean): number {
    let killed = 0;
    for (const task of this.tasks.values()) {
      if (!predicate(task)) continue;
      if (task.status === "running") {
        this.killTaskProcess(task);
        task.status = "killed";
        task.endedAt = Date.now();
        this.notifySettled(task);
        killed++;
      }
      this.removeTaskArtifacts(task);
    }
    return killed;
  }

  start(command: string, hardTimeoutMs: number, options?: ShellStartOptions): ShellTask {
    try {
      return this.launch(command, hardTimeoutMs, options);
    } catch (error) {
      if (!(error instanceof WithheldLaunchRefusal)) throw error;
      return refusedLaunchTask(this.launchHost, command, hardTimeoutMs, options, error);
    }
  }

  private launch(command: string, hardTimeoutMs: number, options?: ShellStartOptions): ShellTask {
    this.cleanupExpired();
    if (options?.interactive === true) return this.startInteractive(options);
    if (this.runningLimitReached()) {
      throw new Error(
        `Too many background shell tasks already running (limit ${this.MAX_RUNNING_TASKS}). ` +
          "Use shell_task with action=list to find them and action=kill to stop ones you no longer need before starting more."
      );
    }
    if (options?.pty === true && isPtyAvailable()) {
      const size = { cols: options.cols ?? 80, rows: options.rows ?? 24 };
      const task = launchPtyTask(this.launchHost, command, hardTimeoutMs, size, options);
      // Race: PTY availability flipped — fall back to pipe.
      return task ?? this.start(command, hardTimeoutMs, options);
    }
    if (shouldUseFileBackedShell()) {
      return this.startFileBacked(command, hardTimeoutMs, undefined, options);
    }
    return launchPipeTask(this.launchHost, command, hardTimeoutMs, options, (error) => {
      if (isSpawnBadFileDescriptor(error)) {
        return this.startFileBacked(command, hardTimeoutMs, error, options);
      }
      throw error;
    });
  }

  private startInteractive(options: ShellStartOptions): ShellTask {
    const size = { cols: options.cols ?? 80, rows: options.rows ?? 24 };
    const task = isPtyAvailable() ? launchInteractiveShell(this.launchHost, size, options) : null;
    if (!task) {
      throw new Error(
        "The terminal needs a pseudo-terminal (node-pty), which is not available in this runtime."
      );
    }
    return task;
  }

  /**
   * Resolves once the task has output past `offset`, has settled, or `waitMs`
   * passed (or `signal` aborted) — a long poll in place of a client timer.
   */
  waitForOutput(
    taskId: string,
    offset: number,
    waitMs: number,
    signal?: AbortSignal
  ): Promise<void> {
    const task = this.tasks.get(taskId);
    if (!task) return Promise.resolve();
    return waitForShellChange(
      task,
      () => task.status !== "running" || shellOutputTotalChars(task) > offset,
      waitMs,
      signal
    );
  }

  private startFileBacked(
    command: string,
    hardTimeoutMs: number,
    fallbackFrom: unknown,
    options: ShellStartOptions | undefined
  ): ShellTask {
    this.cleanupExpired();
    return launchFileBackedTask(this.launchHost, command, hardTimeoutMs, fallbackFrom, options);
  }

  private refresh(task: ShellTask): void {
    refreshFileBackedTask(task, (settled) => this.notifySettled(settled));
  }

  get(taskId: string): ShellTask | undefined {
    this.cleanupExpired();
    const task = this.tasks.get(taskId);
    if (task) this.refresh(task);
    return task;
  }

  /** A `shell_exec` outlived its foreground wait: the model now holds it as a handle. */
  markBackgrounded(taskId: string): void {
    const task = this.tasks.get(taskId);
    if (task) task.backgrounded = true;
  }

  /** The model saw this task's current state (read / wait / kill / settle notice). */
  markObservedByModel(taskId: string, at = Date.now()): void {
    const task = this.tasks.get(taskId);
    if (task) task.modelObservedAt = at;
  }

  private killTaskProcess(task: ShellTask): void {
    if (task.transport === "pty" && task.pty) {
      try {
        task.pty.kill();
      } catch (error) {
        noteSuppressedError("shell-task-manager.killTaskProcess", error, "best-effort");
        return;
      }
      return;
    }
    killProcessGroup(task.pid);
  }

  resize(
    taskId: string,
    cols: number,
    rows: number
  ): { ok: boolean; reason?: string; cols?: number; rows?: number } {
    const task = this.tasks.get(taskId);
    if (!task) return { ok: false, reason: "task not found" };
    return resizeShellTask(task, cols, rows);
  }

  kill(taskId: string): { ok: boolean; reason?: string } {
    // Refresh first: a file-backed task that already exited keeps its real exit
    // code instead of being relabelled "killed".
    const task = this.get(taskId);
    if (!task) return { ok: false, reason: "task not found" };
    if (task.status !== "running") return { ok: false, reason: `task is ${task.status}` };
    this.killTaskProcess(task);
    task.status = "killed";
    task.endedAt = Date.now();
    this.notifySettled(task);
    return { ok: true };
  }

  write(
    taskId: string,
    input: string,
    options: { appendNewline: boolean; closeStdin: boolean }
  ): { ok: boolean; reason?: string; bytesWritten?: number; closedStdin?: boolean } {
    const task = this.get(taskId);
    if (!task) return { ok: false, reason: "task not found" };
    return writeShellTaskInput(task, input, options);
  }

  list(limit: number): ShellTask[] {
    this.cleanupExpired();
    const ids = this.order.slice(-limit).reverse();
    return ids
      .map((id) => {
        const task = this.tasks.get(id);
        if (task) this.refresh(task);
        return task;
      })
      .filter((t): t is ShellTask => !!t);
  }
}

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
  return manager;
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
