/**
 * How a launched task ends: settle once, the hard timeout and the output cap,
 * and reading a file-backed task's output and end state from disk.
 */

import {
  closeSync,
  existsSync,
  fstatSync,
  openSync,
  readFileSync,
  readSync,
  statSync
} from "node:fs";
import {
  SHELL_OUTPUT_HEAD_CHARS,
  SHELL_OUTPUT_TAIL_CHARS,
  appendBoundedShellOutput,
  replaceBoundedShellOutput,
  replaceWindowedShellOutput,
  shellOutputTotalChars
} from "./shell-output-window.js";
import {
  SHELL_OUTPUT_CAP,
  SHELL_OUTPUT_CAP_POLL_MS,
  shellOutputCapNote
} from "./shell-output-cap.js";
import { interpretShellCommandResult } from "./shell-result-interpretation.js";
import { readExitCode } from "./shell-spawn.js";
import type { ShellTask, ShellTaskStatus } from "./shell-task-types.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";

/** What a launch needs from the manager that tracks its tasks. */
export interface ShellLaunchHost {
  readonly workspaceRoot: string;
  register(task: ShellTask): void;
  notifySettled: (task: ShellTask) => void;
  killProcess(task: ShellTask): void;
  removeArtifacts(task: ShellTask): void;
}

export function statusForExit(
  task: Pick<ShellTask, "command" | "printedStdout">,
  code: number,
  output: string
): ShellTaskStatus {
  return interpretShellCommandResult(task.command, code, output, task.printedStdout).isError
    ? "failed"
    : "completed";
}

type FinishTask = (status: ShellTaskStatus, code?: number | null, signal?: string | null) => void;

/**
 * Settle-once bookkeeping shared by every transport: `finish` records the end
 * state, `armTimeout` kills a task that outlives its hard timeout (the process
 * `close` that follows still reports through `finish`).
 */
export function createSettlement(
  host: ShellLaunchHost,
  task: ShellTask
): {
  finish: FinishTask;
  armTimeout: (hardTimeoutMs: number, shellExited?: () => boolean) => void;
  /** Starts the output cap watch; the returned check is also run after every appended chunk. */
  armOutputCap: (cap: number | undefined) => () => void;
} {
  let settled = false;
  let hardTimer: ReturnType<typeof setTimeout> | null = null;
  let capTimer: ReturnType<typeof setInterval> | null = null;
  const finish: FinishTask = (status, code, signal) => {
    if (settled) return;
    settled = true;
    // File-backed output lives on disk until the task settles; a no-op otherwise.
    refreshFileBackedTask(task, host.notifySettled);
    task.status = status;
    task.exitCode = code ?? (task.exitCodePath ? readExitCode(task.exitCodePath) : null);
    task.signal = signal ?? null;
    surfaceWrapperError(task);
    task.endedAt = Date.now();
    if (hardTimer) clearTimeout(hardTimer);
    if (capTimer) clearInterval(capTimer);
    // Output is now captured in memory — the temp dir can go.
    host.removeArtifacts(task);
    host.notifySettled(task);
  };
  const armTimeout = (hardTimeoutMs: number, shellExited?: () => boolean): void => {
    // 0 = no hard timeout: the task runs until it exits or is killed.
    if (hardTimeoutMs <= 0) return;
    hardTimer = setTimeout(() => {
      if (task.status !== "running") return;
      refreshFileBackedTask(task, host.notifySettled);
      appendBoundedShellOutput(
        task,
        `\n(timed out after ${Math.round(hardTimeoutMs / 1000)}s${shellExited?.() ? HELD_OPEN_NOTE : ""})`
      );
      host.killProcess(task);
      task.status = "killed";
      task.endedAt = Date.now();
      host.notifySettled(task);
    }, hardTimeoutMs);
  };
  const armOutputCap = (override: number | undefined): (() => void) => {
    const cap = override ?? SHELL_OUTPUT_CAP;
    const check = (): void => {
      if (task.status !== "running") {
        if (capTimer) clearInterval(capTimer);
        return;
      }
      const emitted = task.outputPath ? fileSizeOf(task.outputPath) : shellOutputTotalChars(task);
      if (emitted <= cap) return;
      if (capTimer) clearInterval(capTimer);
      task.outputNote = shellOutputCapNote(cap);
      if (task.outputPath) refreshFileBackedTask(task, host.notifySettled);
      else appendBoundedShellOutput(task, task.outputNote);
      host.killProcess(task);
      task.status = "killed";
      task.endedAt = Date.now();
      host.notifySettled(task);
    };
    // A redirect writes the file without passing through this process.
    if (task.outputPath) {
      capTimer = setInterval(check, SHELL_OUTPUT_CAP_POLL_MS);
      capTimer.unref?.();
    }
    return check;
  };
  return { finish, armTimeout, armOutputCap };
}

/**
 * Bytes of the sandbox wrapper's stderr kept: its error is a few lines, at the end.
 * @provenance cap
 */
const WRAPPER_ERROR_TAIL_BYTES = 4_000;

/**
 * A wrapper that fails before the runner starts leaves no output and no exit
 * code: its own stderr is the only account of why. Read through the descriptor
 * opened before the spawn, never by name, and closed here.
 */
function surfaceWrapperError(task: ShellTask): void {
  const fd = task.wrapperErrorFd;
  if (fd === undefined) return;
  delete task.wrapperErrorFd;
  try {
    const runnerEnded = task.exitCodePath !== undefined && existsSync(task.exitCodePath);
    const silent = !task.outputPath || fileSizeOf(task.outputPath) === 0;
    if (runnerEnded || !silent || task.exitCode === 0 || task.status === "killed") return;
    const size = fstatSync(fd).size;
    const tail = Buffer.alloc(Math.min(size, WRAPPER_ERROR_TAIL_BYTES));
    const read = readSync(fd, tail, 0, tail.length, size - tail.length);
    const message = tail.toString("utf8", 0, read).trim();
    if (!message) return;
    appendBoundedShellOutput(task, `(the command did not start: ${message})\n`);
    // An exit status that means "no match" for the command is not the command's here.
    task.status = "failed";
  } catch (error) {
    console.warn(
      `[shell] could not read the wrapper error of ${task.id}: ${unknownErrorMessage(error)}`
    );
  } finally {
    closeSync(fd);
  }
}

function fileSizeOf(file: string): number {
  try {
    return statSync(file).size;
  } catch (error) {
    // The runner has not created the log yet, or the task's dir is already gone.
    noteSuppressedError("shell-task-settlement.logSize", error, "probe");
    return 0;
  }
}

const HELD_OPEN_NOTE =
  ": the shell itself had exited, but a process it backgrounded with `&` kept the output open. " +
  "Start servers and other long-running processes with shell_start instead";

export function onProcessClose(
  task: ShellTask,
  finish: FinishTask,
  code: number | null,
  signal: string | null
): void {
  if (task.status === "killed") {
    finish("killed", code, signal);
    return;
  }
  if (code === null) {
    finish("failed", code, signal);
    return;
  }
  finish(statusForExit(task, code, task.output), code, signal);
}

/**
 * Pull a file-backed task's output (and, if the runner already wrote its exit
 * code, its end state) from disk. No-op for other transports.
 */
export function refreshFileBackedTask(
  task: ShellTask,
  notifySettled: (task: ShellTask) => void
): void {
  if (!task.outputPath) return;
  // The file may not exist until the shell command emits output.
  if (existsSync(task.outputPath)) {
    try {
      readFileBackedOutput(task, task.outputPath);
      // The re-read replaced the window, note included.
      if (task.outputNote) appendBoundedShellOutput(task, task.outputNote);
    } catch (error) {
      console.warn(`[shell] could not read output of ${task.id}: ${unknownErrorMessage(error)}`);
    }
  }
  if (task.status === "running" && task.exitCodePath && existsSync(task.exitCodePath)) {
    const exitCode = readExitCode(task.exitCodePath);
    task.exitCode = exitCode;
    task.status =
      exitCode === null || interpretShellCommandResult(task.command, exitCode, task.output).isError
        ? "failed"
        : "completed";
    task.endedAt = Date.now();
    notifySettled(task);
  }
}

/**
 * A UTF-8 character is at most 4 bytes: a log up to this size is read whole.
 * @provenance derived
 */
const READ_WHOLE_BYTES = (SHELL_OUTPUT_HEAD_CHARS + SHELL_OUTPUT_TAIL_CHARS) * 4;

/**
 * The window of a log: all of it when small, otherwise only its first and last
 * bytes — never the middle of a log that may be gigabytes (offsets then count
 * bytes, which is what the file holds).
 */
function readFileBackedOutput(task: ShellTask, file: string): void {
  const size = statSync(file).size;
  if (size <= READ_WHOLE_BYTES) {
    replaceBoundedShellOutput(task, readFileSync(file, "utf8"));
    return;
  }
  const fd = openSync(file, "r");
  try {
    const head = Buffer.alloc(SHELL_OUTPUT_HEAD_CHARS);
    const tail = Buffer.alloc(SHELL_OUTPUT_TAIL_CHARS);
    const headRead = readSync(fd, head, 0, head.length, 0);
    const tailRead = readSync(fd, tail, 0, tail.length, size - tail.length);
    replaceWindowedShellOutput(task, {
      head: head.toString("utf8", 0, headRead),
      tail: tail.toString("utf8", 0, tailRead),
      totalChars: size
    });
  } finally {
    closeSync(fd);
  }
}
