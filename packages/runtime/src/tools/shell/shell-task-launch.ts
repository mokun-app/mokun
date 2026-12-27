import { closeSync, mkdirSync, openSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { appendBoundedShellOutput } from "./shell-output-window.js";
import { createFullScreenTracker, renderTerminalText } from "./terminal-text.js";
import { resolveInteractiveShell } from "./interactive-shell.js";
import { WithheldLaunchRefusal } from "../../sandbox/spawn-plan-seatbelt.js";
import { spawnPtySession } from "./shell-pty.js";
import { buildFileBackedShellScripts, resolveShellPlan, spawnShellProcess } from "./shell-spawn.js";
import type { ShellStartOptions, ShellTask } from "./shell-task-types.js";
import {
  createSettlement,
  onProcessClose,
  statusForExit,
  type ShellLaunchHost
} from "./shell-task-settlement.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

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
  const wrapperErrorFd = openSync(path.join(dir, "wrapper.err"), "w+", 0o600);
  let spawned: ReturnType<typeof spawnShellProcess>;
  try {
    spawned = spawnShellProcess({
      command: runnerScript,
      stderrFd: wrapperErrorFd,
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
    closeSync(wrapperErrorFd);
    if (error instanceof WithheldLaunchRefusal) throw error;
    throw new Error(fileBackedLaunchFailure(fallbackFrom, error));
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
    wrapperErrorFd,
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

/** A forced file-backed launch has no pipe error before it: only its own failure is named. */
export function fileBackedLaunchFailure(fallbackFrom: unknown, error: unknown): string {
  const second = unknownErrorMessage(error);
  return fallbackFrom === undefined || fallbackFrom === null
    ? `shell spawn failed (${second})`
    : `shell spawn failed (${unknownErrorMessage(fallbackFrom)}); file-backed fallback also failed (${second})`;
}
