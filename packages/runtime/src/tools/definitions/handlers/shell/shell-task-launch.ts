import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  statSync,
  writeFileSync
} from "node:fs";
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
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
import { createFullScreenTracker, renderTerminalText } from "./terminal-text.js";
import { interpretShellCommandResult } from "./shell-result-interpretation.js";
import { resolveInteractiveShell } from "./interactive-shell.js";
import { WithheldLaunchRefusal } from "../../../shell-sandbox/spawn-plan-seatbelt.js";
import { spawnPtySession } from "./shell-pty.js";
import {
  buildFileBackedShellScripts,
  readExitCode,
  resolveShellPlan,
  spawnShellProcess
} from "./shell-spawn.js";
import type { ShellStartOptions, ShellTask, ShellTaskStatus } from "./shell-task-types.js";
import { noteSuppressedError, unknownErrorMessage } from "../../../../utils/unknown-error.js";

/** What a launch needs from the manager that tracks its tasks. */
export interface ShellLaunchHost {
  readonly workspaceRoot: string;
  register(task: ShellTask): void;
  notifySettled: (task: ShellTask) => void;
  killProcess(task: ShellTask): void;
  removeArtifacts(task: ShellTask): void;
}

function newTaskId(): string {
  return `shell_${randomUUID().slice(0, 8)}`;
}

function baseTask(
  id: string,
  command: string,
  cwd: string,
  hardTimeoutMs: number,
  options: ShellStartOptions | undefined
): Pick<
  ShellTask,
  | "id"
  | "command"
  | "cwd"
  | "startedAt"
  | "status"
  | "output"
  | "outputTruncated"
  | "hardTimeoutMs"
  | "origin"
  | "backgrounded"
  | "owner"
  | "widening"
  | "readOnlyDocuments"
> {
  const origin = options?.origin ?? "start";
  return {
    id,
    command,
    cwd,
    startedAt: Date.now(),
    status: "running",
    output: "",
    outputTruncated: false,
    hardTimeoutMs,
    origin,
    ...(options?.owner ? { owner: options.owner } : {}),
    ...(options?.widening ? { widening: options.widening } : {}),
    ...(options?.readOnlyDocuments?.length ? { readOnlyDocuments: options.readOnlyDocuments } : {}),
    backgrounded: origin === "start"
  };
}

function readOnlyFilesOf(options: ShellStartOptions | undefined): string[] | undefined {
  return options?.readOnlyDocuments?.map((document) => document.path);
}

/** What the shell runs: the model's command behind the skill-env exports, if any. */
function executedCommand(command: string, options: ShellStartOptions | undefined): string {
  return options?.envPrefix ? `${options.envPrefix}; ${command}` : command;
}

function statusForExit(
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
function createSettlement(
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

function fileSizeOf(file: string): number {
  try {
    return statSync(file).size;
  } catch (error) {
    // The runner has not created the log yet, or the task's dir is already gone.
    noteSuppressedError("shell-task-launch.logSize", error, "probe");
    return 0;
  }
}

/** Pipe-backed process. `onSpawnFailure` decides what an unspawnable pipe becomes. */
export function launchPipeTask(
  host: ShellLaunchHost,
  command: string,
  hardTimeoutMs: number,
  options: ShellStartOptions | undefined,
  onSpawnFailure: (error: unknown) => ShellTask
): ShellTask {
  const cwd = options?.cwd ?? host.workspaceRoot;
  let spawned: ReturnType<typeof spawnShellProcess>;
  try {
    spawned = spawnShellProcess({
      command: executedCommand(command, options),
      workspaceRoot: host.workspaceRoot,
      transport: "pipe",
      cwd,
      escalate: options?.escalate === true,
      writableRoots: options?.writableRoots,
      widening: options?.widening,
      readOnlyFiles: readOnlyFilesOf(options),
      readOnlyRoots: options?.readOnlyRoots
    });
  } catch (error) {
    return onSpawnFailure(error);
  }
  const { proc, networkNote, containment } = spawned;
  const task: ShellTask = {
    ...baseTask(newTaskId(), command, cwd, hardTimeoutMs, options),
    pid: proc.pid ?? 0,
    proc,
    transport: "pipe",
    ...(containment ? { containment } : {}),
    ...(networkNote ? { networkNote } : {})
  };
  host.register(task);

  const { finish, armTimeout, armOutputCap } = createSettlement(host, task);
  const checkCap = armOutputCap(options?.outputCap);
  // `exit` is the shell itself; `close` waits for its pipes, which a process
  // it backgrounded (`server &`) keeps open.
  let shellExited = false;
  proc.on("exit", () => {
    shellExited = true;
  });
  const onChunk = (chunk: Buffer): void => {
    appendBoundedShellOutput(task, chunk.toString());
    checkCap();
  };
  proc.stdout?.on("data", (chunk: Buffer) => {
    if (!task.printedStdout && /\S/.test(chunk.toString())) task.printedStdout = true;
    onChunk(chunk);
  });
  proc.stderr?.on("data", onChunk);
  proc.on("error", (err) => {
    appendBoundedShellOutput(task, `(spawn error: ${err.message})`);
    finish("error", null, null);
  });
  proc.on("close", (code, signal) => onProcessClose(task, finish, code, signal));
  armTimeout(hardTimeoutMs, () => shellExited);
  return task;
}

const HELD_OPEN_NOTE =
  ": the shell itself had exited, but a process it backgrounded with `&` kept the output open. " +
  "Start servers and other long-running processes with shell_start instead";

function onProcessClose(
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
 * Real PTY session (node-pty), wrapped by the same OS sandbox plan as pipe
 * tasks. Null when the PTY could not be created (availability flipped).
 */
export function launchPtyTask(
  host: ShellLaunchHost,
  command: string,
  hardTimeoutMs: number,
  size: { cols: number; rows: number },
  options: ShellStartOptions | undefined
): ShellTask | null {
  const cwd = options?.cwd ?? host.workspaceRoot;
  const plan = resolveShellPlan({
    command: executedCommand(command, options),
    workspaceRoot: host.workspaceRoot,
    transport: "pipe",
    cwd,
    escalate: options?.escalate === true,
    writableRoots: options?.writableRoots,
    widening: options?.widening,
    readOnlyFiles: readOnlyFilesOf(options),
    readOnlyRoots: options?.readOnlyRoots
  });
  const pty = spawnPtySession({
    file: plan.binary,
    args: plan.args,
    cwd,
    env: plan.env,
    cols: size.cols,
    rows: size.rows
  });
  if (!pty) return null;

  const task: ShellTask = {
    ...baseTask(newTaskId(), command, cwd, hardTimeoutMs, options),
    pid: pty.pid,
    pty,
    transport: "pty",
    ...(plan.containment ? { containment: plan.containment } : {}),
    cols: size.cols,
    rows: size.rows,
    ...(plan.networkNote ? { networkNote: plan.networkNote } : {})
  };
  host.register(task);

  const { finish, armTimeout, armOutputCap } = createSettlement(host, task);
  const checkCap = armOutputCap(options?.outputCap);
  pty.onData((chunk) => {
    appendBoundedShellOutput(task, chunk);
    checkCap();
  });
  // `PtySession.onExit` fires after the output drained (shell-pty.ts); the
  // status reads the rendered screen text, not raw escape sequences.
  pty.onExit(({ exitCode, signal }) => {
    const signalName = signal != null ? String(signal) : null;
    if (task.status === "killed") {
      finish("killed", exitCode, signalName);
      return;
    }
    finish(statusForExit(task, exitCode, renderTerminalText(task.output)), exitCode, signalName);
  });
  armTimeout(hardTimeoutMs);
  return task;
}

/**
 * The user's login shell on a PTY, outside the OS sandbox and without a hard
 * timeout: it lives until the user exits it, closes its tab or the runtime
 * shuts down (`killAll`). Null when no PTY could be created — there is no
 * pipe fallback for an interactive shell.
 */
export function launchInteractiveShell(
  host: ShellLaunchHost,
  size: { cols: number; rows: number },
  options: ShellStartOptions | undefined
): ShellTask | null {
  const plan = resolveInteractiveShell();
  const cwd = options?.cwd ?? host.workspaceRoot;
  const pty = spawnPtySession({ ...plan, cwd, cols: size.cols, rows: size.rows });
  if (!pty) return null;
  const task: ShellTask = {
    ...baseTask(newTaskId(), path.basename(plan.file), cwd, 0, { ...options, origin: "inspector" }),
    pid: pty.pid,
    pty,
    transport: "pty",
    cols: size.cols,
    rows: size.rows,
    interactive: true
  };
  host.register(task);
  const { finish } = createSettlement(host, task);
  const followFullScreen = createFullScreenTracker();
  pty.onData((chunk) => {
    task.fullScreenOpen = followFullScreen(chunk);
    appendBoundedShellOutput(task, chunk);
  });
  pty.onExit(({ exitCode, signal }) => {
    const signalName = signal != null ? String(signal) : null;
    finish(
      task.status === "killed" ? "killed" : exitCode === 0 ? "completed" : "failed",
      exitCode,
      signalName
    );
  });
  return task;
}

/**
 * A command the sandbox refused before anything ran: an ordinary failed task
 * (exit 126, the refusal as its output) that settles at once.
 */
export function refusedLaunchTask(
  host: ShellLaunchHost,
  command: string,
  hardTimeoutMs: number,
  options: ShellStartOptions | undefined,
  refusal: WithheldLaunchRefusal
): ShellTask {
  const task: ShellTask = {
    ...baseTask(newTaskId(), command, options?.cwd ?? host.workspaceRoot, hardTimeoutMs, options),
    pid: 0,
    transport: "pipe",
    containment: refusal.containment
  };
  appendBoundedShellOutput(task, `${refusal.message}\n`);
  host.register(task);
  createSettlement(host, task).finish("failed", 126, null);
  return task;
}

/**
 * Output redirected to a temp file, read back on demand. Used when pipes are
 * unavailable (`fallbackFrom` carries the pipe error) or forced.
 */
export function launchFileBackedTask(
  host: ShellLaunchHost,
  command: string,
  hardTimeoutMs: number,
  fallbackFrom: unknown,
  options: ShellStartOptions | undefined
): ShellTask {
  const id = newTaskId();
  const dir = path.join(os.tmpdir(), "mokun-shell", id);
  mkdirSync(dir, { recursive: true });
  const commandPath = path.join(dir, "command.sh");
  const outputPath = path.join(dir, "output.log");
  const exitCodePath = path.join(dir, "exit-code");
  const { commandScript, runnerScript } = buildFileBackedShellScripts({
    command: executedCommand(command, options),
    commandPath,
    outputPath,
    exitCodePath
  });
  writeFileSync(commandPath, commandScript, { encoding: "utf8", mode: 0o700 });

  const cwd = options?.cwd ?? host.workspaceRoot;
  let spawned: ReturnType<typeof spawnShellProcess>;
  try {
    spawned = spawnShellProcess({
      command: runnerScript,
      authoredCommand: executedCommand(command, options),
      workspaceRoot: host.workspaceRoot,
      transport: "file",
      cwd,
      escalate: options?.escalate === true,
      // The sandboxed runner writes its output and exit code here; a private /tmp hides the dir.
      writableRoots: [...(options?.writableRoots ?? []), dir],
      widening: options?.widening,
      readOnlyFiles: readOnlyFilesOf(options),
      readOnlyRoots: options?.readOnlyRoots
    });
  } catch (error) {
    if (error instanceof WithheldLaunchRefusal) throw error;
    const first = unknownErrorMessage(fallbackFrom);
    const second = unknownErrorMessage(error);
    throw new Error(
      first
        ? `shell spawn failed (${first}); file-backed fallback also failed (${second})`
        : `shell spawn failed (${second})`
    );
  }
  const { proc, networkNote, containment } = spawned;
  const task: ShellTask = {
    ...baseTask(id, command, cwd, hardTimeoutMs, options),
    pid: proc.pid ?? 0,
    output: fallbackFrom
      ? `(pipe-backed shell unavailable: ${unknownErrorMessage(fallbackFrom)}; using file-backed shell)\n`
      : "",
    transport: "file",
    ...(containment ? { containment } : {}),
    outputPath,
    exitCodePath,
    ...(networkNote ? { networkNote } : {})
  };
  host.register(task);

  const { finish, armTimeout, armOutputCap } = createSettlement(host, task);
  armOutputCap(options?.outputCap);
  proc.on("error", (err) => {
    appendBoundedShellOutput(task, `(spawn error: ${err.message})`);
    finish("error", null, null);
  });
  proc.on("close", (code, signal) => onProcessClose(task, finish, code, signal));
  armTimeout(hardTimeoutMs);
  return task;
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
