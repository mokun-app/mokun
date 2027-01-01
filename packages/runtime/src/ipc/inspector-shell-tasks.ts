/**
 * Inspector shell task lane — extends ShellTaskManager for the GUI terminal.
 * One tab = one interactive login shell on a PTY (`startInspectorShellTask`);
 * this owner covers start / long-poll read / key input / resize / kill without
 * a second process-control plane. The model reads the tab (`read_terminal`),
 * it never writes to it.
 */

import { type ShellTaskManager } from "../tools/shell/shell-task-manager.js";
import {
  getShellManager,
  peekShellManager,
  shellRootsOfProject
} from "../tools/shell/shell-task-registry.js";
import { toShellTaskView } from "../tools/definitions/handlers/shell/shell-task-view.js";
import { readShellOutputWindow } from "../tools/shell/shell-output-window.js";
import type { ShellTaskOrigin } from "../tools/shell/shell-task-types.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

/**
 * Longest a read holds the connection waiting for output; the client asks
 * again. Far below the clients' request timeouts.
 * @provenance cap
 */
const MAX_READ_WAIT_MS = 15_000;

export interface InspectorShellTaskListItem {
  taskId: string;
  command: string;
  status: string;
  origin: ShellTaskOrigin;
  startedAtMs: number;
  endedAtMs?: number;
  pid?: number;
  exitCode?: number | null;
  signal?: string | null;
  /** The user pressed stop; a stop without it came from the agent or the system. */
  stoppedByUser?: true;
  pty: boolean;
  /** The chat whose agent (or sub-agent) started it. */
  sessionId?: string;
  /** The user's own login shell (a terminal tab), not background work. */
  interactive: boolean;
}

export interface InspectorShellTaskListResult {
  success: boolean;
  tasks?: InspectorShellTaskListItem[];
  error?: string;
}

export interface InspectorShellTaskStartResult {
  success: boolean;
  taskId?: string;
  command?: string;
  status?: string;
  pty?: boolean;
  cols?: number;
  rows?: number;
  error?: string;
}

export interface InspectorShellTaskReadResult {
  success: boolean;
  taskId?: string;
  status?: string;
  output?: string;
  /** Absolute offset for the next read (always pass this back). */
  nextOffset?: number;
  outputTruncated?: boolean;
  exitCode?: number | null;
  signal?: string | null;
  acceptsStdin?: boolean;
  needsInput?: boolean;
  error?: string;
}

/**
 * Background-task panel inventory: every task the managers of `roots` still
 * hold (running plus settled within their retention window), newest first.
 * Managers are per root and a model's shell runs in its session's effective
 * root (chat folder, worktree), so the panel passes the roots it may show.
 * A root without a manager has no tasks and gets none created.
 * A command the model waited for in the foreground is inline in the chat and
 * never listed. `origin` lets the panel group the model's background work beside the user's
 * own terminal lanes; kill/read stay per-task and origin-agnostic.
 */
export function listInspectorShellTasks(
  roots: readonly string[],
  filter?: { origin?: ShellTaskOrigin }
): InspectorShellTaskListResult {
  try {
    const tasks = [...new Set(roots)]
      .flatMap((root) => peekShellManager(root)?.list(Number.MAX_SAFE_INTEGER) ?? [])
      .filter((task) => task.origin === "inspector" || task.backgrounded)
      .filter((task) => !filter?.origin || task.origin === filter.origin)
      .sort((a, b) => b.startedAt - a.startedAt)
      .map((task): InspectorShellTaskListItem => ({
        taskId: task.id,
        command: task.command,
        status: task.status,
        origin: task.origin,
        startedAtMs: task.startedAt,
        ...(typeof task.endedAt === "number" ? { endedAtMs: task.endedAt } : {}),
        ...(typeof task.pid === "number" && task.pid > 0 ? { pid: task.pid } : {}),
        ...(task.exitCode !== undefined ? { exitCode: task.exitCode ?? null } : {}),
        ...(task.signal ? { signal: task.signal } : {}),
        ...(task.stoppedByUser ? { stoppedByUser: true } : {}),
        ...(task.owner?.sessionId ? { sessionId: task.owner.sessionId } : {}),
        pty: task.transport === "pty",
        interactive: task.interactive === true
      }));
    return { success: true, tasks };
  } catch (error) {
    return { success: false, error: unknownErrorMessage(error) };
  }
}

/** The user's terminal root first, then the focused chat's, then the project's other worktrees. */
export function shellTaskRoots(deps: {
  workspaceRoot: string;
  shellTaskRoots?: () => readonly string[];
}): string[] {
  return shellRootsOfProject([deps.workspaceRoot, ...(deps.shellTaskRoots?.() ?? [])]);
}

/** Where a per-task call looks: the one root, or every root the panel may show. */
export type ShellTaskRoots = string | readonly string[];

/** The manager (among `roots`) that holds `taskId`; task ids are random per task. */
function managerHoldingShellTask(
  roots: ShellTaskRoots,
  taskId: string
): ShellTaskManager | undefined {
  const rootList = typeof roots === "string" ? [roots] : roots;
  for (const root of rootList) {
    const manager = peekShellManager(root);
    if (manager?.get(taskId)) return manager;
  }
  return undefined;
}

/** Start the user's login shell (one terminal tab) in `workspaceRoot`. */
export function startInspectorShellTask(
  workspaceRoot: string,
  options?: { cols?: number; rows?: number; cwd?: string }
): InspectorShellTaskStartResult {
  try {
    // `inspector` origin: the user's terminal is never listed to the model,
    // never announced as a settle notice, and never holds a final answer.
    const task = getShellManager(workspaceRoot).start("", 0, {
      origin: "inspector",
      interactive: true,
      ...(options?.cwd ? { cwd: options.cwd } : {}),
      ...(typeof options?.cols === "number" ? { cols: options.cols } : {}),
      ...(typeof options?.rows === "number" ? { rows: options.rows } : {})
    });
    return {
      success: true,
      taskId: task.id,
      command: task.command,
      status: task.status,
      pty: task.transport === "pty",
      ...(typeof task.cols === "number" ? { cols: task.cols } : {}),
      ...(typeof task.rows === "number" ? { rows: task.rows } : {})
    };
  } catch (error) {
    return {
      success: false,
      error: unknownErrorMessage(error)
    };
  }
}

/**
 * `waitMs` > 0 holds the answer until the task has output past `offset`, has
 * settled, or the wait ran out: typing echoes at once and an idle tab costs
 * one request per wait instead of a timer-driven poll.
 */
export async function readInspectorShellTask(
  roots: ShellTaskRoots,
  taskId: string,
  offset = 0,
  options?: { waitMs?: number; signal?: AbortSignal }
): Promise<InspectorShellTaskReadResult> {
  const id = taskId.trim();
  if (!id) {
    return { success: false, error: "taskId is required" };
  }
  const manager = managerHoldingShellTask(roots, id);
  if (!manager?.get(id)) {
    return { success: false, error: "task not found" };
  }
  const waitMs = Math.min(MAX_READ_WAIT_MS, Math.max(0, options?.waitMs ?? 0));
  await manager.waitForOutput(id, Math.max(0, offset), waitMs, options?.signal);
  const task = manager.get(id);
  if (!task) {
    return { success: false, error: "task not found" };
  }
  const view = toShellTaskView(task);
  // `offset` is an absolute position in everything the task emitted. Once the
  // bounded window rolls, the dropped middle comes back as one omission note,
  // so the client must continue from `nextOffset`, not offset + output length.
  const window = readShellOutputWindow(task, offset);
  return {
    success: true,
    taskId: task.id,
    status: task.status,
    output: window.text,
    nextOffset: window.nextOffset,
    outputTruncated: task.outputTruncated,
    exitCode: task.exitCode ?? null,
    signal: task.signal ?? null,
    acceptsStdin: view.accepts_stdin === true,
    needsInput: view.needs_input === true
  };
}

/** Raw key input: bytes go to the PTY as typed, no newline is added. */
export function writeInspectorShellTask(
  roots: ShellTaskRoots,
  taskId: string,
  input: string
): { success: boolean; bytesWritten?: number; error?: string } {
  const id = taskId.trim();
  if (!id) {
    return { success: false, error: "taskId is required" };
  }
  const manager = managerHoldingShellTask(roots, id);
  if (!manager) return { success: false, error: "task not found" };
  const result = manager.write(id, input, { appendNewline: false, closeStdin: false });
  if (!result.ok) {
    return { success: false, error: result.reason ?? "write failed" };
  }
  return {
    success: true,
    ...(typeof result.bytesWritten === "number" ? { bytesWritten: result.bytesWritten } : {})
  };
}

/** `roots`: every root a task may live in (the panel kills what it listed). */
export function killInspectorShellTask(
  roots: ShellTaskRoots,
  taskId: string
): { success: boolean; error?: string } {
  const id = taskId.trim();
  if (!id) {
    return { success: false, error: "taskId is required" };
  }
  const manager = managerHoldingShellTask(roots, id);
  if (!manager) return { success: false, error: "task not found" };
  const result = manager.kill(id, "user");
  if (!result.ok) {
    return { success: false, error: result.reason ?? "kill failed" };
  }
  return { success: true };
}

export function resizeInspectorShellTask(
  roots: ShellTaskRoots,
  taskId: string,
  cols: number,
  rows: number
): { success: boolean; cols?: number; rows?: number; error?: string } {
  const id = taskId.trim();
  if (!id) {
    return { success: false, error: "taskId is required" };
  }
  const manager = managerHoldingShellTask(roots, id);
  if (!manager) return { success: false, error: "task not found" };
  const result = manager.resize(id, cols, rows);
  if (!result.ok) {
    return { success: false, error: result.reason ?? "resize failed" };
  }
  return {
    success: true,
    ...(typeof result.cols === "number" ? { cols: result.cols } : {}),
    ...(typeof result.rows === "number" ? { rows: result.rows } : {})
  };
}
