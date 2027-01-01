/**
 * What a finished command left running with `&`. Its shell is gone, so no task holds it any more:
 * it keeps its port, and neither the chat nor the user can see or stop it. It is taken over as a
 * background task of its own, found through the process group every shell task is started in.
 *
 * On Windows there are no groups, and the Linux sandbox ends such programs with the command.
 */

import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { buildUserToolEnv } from "../../platform/user-tool-env.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { ShellTask } from "./shell-task-types.js";

/** Upper bound on the one process listing. @provenance cap */
const LISTING_TIMEOUT_MS = 1_500;
/** How often a program taken over is looked at: nothing reports its end. @provenance design */
const LIVENESS_POLL_MS = 2_000;

function groupIsAlive(groupId: number): boolean {
  try {
    process.kill(-groupId, 0);
    return true;
  } catch (error) {
    noteSuppressedError("shell-left-running.groupIsAlive", error, "probe");
    return false;
  }
}

/** The command lines of a process group, from `ps -o pgid=,command=` output. */
export function commandsOfGroup(listing: string, groupId: number): string[] {
  return listing.split("\n").flatMap((line) => {
    const row = /^\s*(\d+)\s+(.+?)\s*$/.exec(line);
    return row && Number(row[1]) === groupId ? [row[2]!] : [];
  });
}

function groupCommands(groupId: number): string[] {
  try {
    const listing = execFileSync("ps", ["-A", "-ww", "-o", "pgid=,command="], {
      encoding: "utf8",
      env: buildUserToolEnv(),
      timeout: LISTING_TIMEOUT_MS,
      maxBuffer: 8 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"]
    });
    return commandsOfGroup(listing, groupId);
  } catch (error) {
    noteSuppressedError("shell-left-running.groupCommands", error, "probe");
    return [];
  }
}

/** The task for what `ended` left running; undefined when nothing did. */
export function takeOverLeftRunning(
  ended: ShellTask,
  platform: NodeJS.Platform = process.platform
): ShellTask | undefined {
  const endedItself = ended.status === "completed" || ended.status === "failed";
  if (platform === "win32" || !endedItself || ended.transport === "pty" || ended.pid <= 0) {
    return undefined;
  }
  if (!groupIsAlive(ended.pid)) return undefined;
  const commands = groupCommands(ended.pid);
  // One that was only finishing its last line is gone by now.
  if (commands.length === 0 || !groupIsAlive(ended.pid)) return undefined;
  return {
    id: `shell_${randomUUID().slice(0, 8)}`,
    command: commands.join("\n"),
    cwd: ended.cwd,
    pid: ended.pid,
    startedAt: ended.startedAt,
    status: "running",
    output: "",
    outputTruncated: false,
    hardTimeoutMs: 0,
    transport: "group",
    origin: "start",
    backgrounded: true,
    // The command's own result names it, so its end is no news the model waits for.
    modelObservedAt: Date.now(),
    ...(ended.owner ? { owner: ended.owner } : {}),
    ...(ended.containment ? { containment: ended.containment } : {})
  };
}

/** Calls `onEnd` once no program of the task's group is left. */
export function watchLeftRunning(task: ShellTask, onEnd: () => void): void {
  const timer = setInterval(() => {
    if (task.status === "running" && groupIsAlive(task.pid)) return;
    clearInterval(timer);
    if (task.status === "running") onEnd();
  }, LIVENESS_POLL_MS);
  timer.unref();
}

/** What the command's result says about it. */
export function leftRunningNote(task: ShellTask): string {
  return task.leftRunning
    ? `\n(still running in the background as task ${task.leftRunning.id}: ${task.leftRunning.command}\nStop it with shell_task action=kill when it is no longer needed.)`
    : "";
}
