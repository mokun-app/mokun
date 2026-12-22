/**
 * The phone's Background slot: what the model has running or just finished in
 * the background, as a title, a status and two times. A command line carries
 * paths, arguments and secrets, so the title is only the program that runs;
 * the Mac's own panel keeps polling `listInspectorShellTasks` for the full row.
 */

import { listInspectorShellTasks, shellTaskRoots } from "./inspector-shell-tasks.js";
import { trimEnds } from "../utils/char-trim.js";

export interface BackgroundTaskWire {
  id: string;
  /** The program the command runs, never its arguments or location. */
  title: string;
  status: string;
  startedAtMs: number;
  endedAtMs?: number;
}

/**
 * Newest rows only: the manager retains settled tasks for a while, and a phone
 * list past a screen or two is noise.
 * @provenance cap
 */
const MAX_BACKGROUND_TASKS = 20;

const FALLBACK_TITLE = "command";

/** First word of a shell command that is not a `NAME=value` prefix, reduced to its file name. */
export function backgroundTaskTitle(command: string): string {
  const words = command.trim().split(/\s+/u);
  const program = words.find((word) => !/^[A-Za-z_][A-Za-z0-9_]*=/u.test(word)) ?? "";
  const name = trimEnds(program, "\"'").split(/[\\/]/u).pop() ?? "";
  return /[\p{L}\p{N}]/u.test(name) ? name : FALLBACK_TITLE;
}

export function projectBackgroundTasks(deps: {
  workspaceRoot: string;
  shellTaskRoots?: () => readonly string[];
}): BackgroundTaskWire[] {
  const listed = listInspectorShellTasks(shellTaskRoots(deps));
  return (listed.tasks ?? [])
    .filter((task) => task.origin !== "inspector" && !task.interactive)
    .slice(0, MAX_BACKGROUND_TASKS)
    .map((task) => ({
      id: task.taskId,
      title: backgroundTaskTitle(task.command),
      status: task.status,
      startedAtMs: task.startedAtMs,
      ...(task.endedAtMs !== undefined ? { endedAtMs: task.endedAtMs } : {})
    }));
}
