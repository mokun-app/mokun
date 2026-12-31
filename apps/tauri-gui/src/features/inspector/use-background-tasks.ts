import { useCallback, useEffect, useState } from "react";
import type { BackgroundTaskItem } from "../../domain/background-task.js";
import { uiText } from "../../i18n/ui-text.js";

export interface BackgroundTaskApi {
  /** Null when the call failed — the owner keeps its last list. */
  list(): Promise<BackgroundTaskItem[] | null>;
  kill(taskId: string): Promise<void>;
  /** Everything the task printed that is still held; null when it is gone. */
  read(taskId: string): Promise<string | null>;
}

export interface BackgroundTasks {
  tasks: BackgroundTaskItem[];
  error: string | null;
  kill(task: BackgroundTaskItem): Promise<void>;
  read(taskId: string): Promise<string | null>;
}

export const NO_TASKS: BackgroundTasks = {
  tasks: [],
  error: null,
  kill: async () => {},
  read: async () => null
};

/** The inspector's refresh cadence, as on the Mac. @provenance contract */
export const POLL_MS = 4_000;

/** Shell tasks still running — the Background slot's count badge. */
export function runningTaskCount(tasks: readonly BackgroundTaskItem[]): number {
  return tasks.filter((task) => task.status === "running").length;
}

/** The facts the Background slot and panel show of a task; an unchanged list keeps its identity. */
export function sameBackgroundTasks(
  a: readonly BackgroundTaskItem[],
  b: readonly BackgroundTaskItem[]
): boolean {
  return (
    a.length === b.length &&
    a.every((task, index) => {
      const other = b[index];
      return (
        other !== undefined &&
        task.taskId === other.taskId &&
        task.command === other.command &&
        task.status === other.status &&
        task.startedAtMs === other.startedAtMs &&
        task.endedAtMs === other.endedAtMs &&
        task.pid === other.pid &&
        task.exitCode === other.exitCode &&
        task.signal === other.signal &&
        task.pty === other.pty
      );
    })
  );
}

/**
 * The model's background tasks, polled on the inspector's cadence while the
 * window is visible and `active` (an inspector surface shows or can offer the
 * slot). One owner for the slot facts (enablement, badge) and the Background
 * panel, so a task another turn started is reachable and counted. `scopeKey`
 * resets the list when the workspace or session changes.
 */
export function useBackgroundTasks(
  taskApi: BackgroundTaskApi | undefined,
  scopeKey = "",
  active = true
): BackgroundTasks {
  const [tasks, setTasks] = useState<BackgroundTaskItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!taskApi) return;
    let all: BackgroundTaskItem[] | null = null;
    try {
      all = await taskApi.list();
    } catch {
      // A rejected call (runtime not connected yet) is a failed poll like a null one.
    }
    if (!all) {
      // One bad poll keeps the last list on screen.
      setError(uiText("inspector.runLog.taskListFailed"));
      return;
    }
    // The GUI terminal's own lane has its own UI; this tracks the model's background work.
    const next = all.filter((task) => task.origin !== "inspector");
    setTasks((prev) => (sameBackgroundTasks(prev, next) ? prev : next));
    setError(null);
  }, [taskApi]);

  useEffect(() => {
    setTasks((prev) => (prev.length === 0 ? prev : []));
    setError(null);
    if (!taskApi || !active) return;
    let alive = true;
    const poll = () => {
      if (alive && !document.hidden) void refresh();
    };
    poll();
    const timer = setInterval(poll, POLL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [taskApi, refresh, scopeKey, active]);

  const kill = useCallback(
    async (task: BackgroundTaskItem) => {
      try {
        await taskApi?.kill(task.taskId);
        await refresh();
      } catch {
        setError(uiText("inspector.runLog.taskKillFailed"));
      }
    },
    [taskApi, refresh]
  );

  const read = useCallback(
    async (taskId: string) => (taskApi ? taskApi.read(taskId).catch(() => null) : null),
    [taskApi]
  );

  return { tasks, error, kill, read };
}
