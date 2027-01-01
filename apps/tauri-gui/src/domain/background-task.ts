/**
 * Background shell tasks (`listInspectorShellTasks` over the runtime
 * ShellTaskManager): the panel inventory behind the Mac run-log section —
 * `origin` separates the model's background work from the GUI terminal's
 * own lane, which the panel hides.
 */

import { isRecord } from "./is-record.js";

export interface BackgroundTaskItem {
  taskId: string;
  command: string;
  status: string;
  /** `exec`/`start` are model-started; `inspector` is the GUI terminal lane. */
  origin: string;
  startedAtMs: number;
  endedAtMs: number | null;
  pid: number | null;
  exitCode: number | null;
  signal: string | null;
  pty: boolean;
  /** The user pressed stop; a stop without it came from the agent or the system. */
  stoppedByUser: boolean;
  /** The chat whose agent started it; null for an older runtime. */
  sessionId: string | null;
}

/** The listing, or null for a failed call — the panel keeps its last list instead of blanking. */
export function readBackgroundTaskList(value: unknown): BackgroundTaskItem[] | null {
  if (!isRecord(value) || value.success !== true || !Array.isArray(value.tasks)) return null;
  return value.tasks.filter(isRecord).map((task) => ({
    taskId: typeof task.taskId === "string" ? task.taskId : "",
    command: typeof task.command === "string" ? task.command : "",
    status: typeof task.status === "string" ? task.status : "",
    origin: typeof task.origin === "string" ? task.origin : "",
    startedAtMs: typeof task.startedAtMs === "number" ? task.startedAtMs : 0,
    endedAtMs: typeof task.endedAtMs === "number" ? task.endedAtMs : null,
    pid: typeof task.pid === "number" ? task.pid : null,
    exitCode: typeof task.exitCode === "number" ? task.exitCode : null,
    signal: typeof task.signal === "string" ? task.signal : null,
    pty: task.pty === true,
    stoppedByUser: task.stoppedByUser === true,
    sessionId: typeof task.sessionId === "string" ? task.sessionId : null
  }));
}

/** Human uptime ("4m", "1h 12m"); null while the task is still starting. */
export function backgroundTaskUptime(task: BackgroundTaskItem, nowMs: number): string | null {
  if (!Number.isFinite(task.startedAtMs) || task.startedAtMs <= 0) return null;
  const seconds = Math.max(0, Math.round(((task.endedAtMs ?? nowMs) - task.startedAtMs) / 1000));
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
}
