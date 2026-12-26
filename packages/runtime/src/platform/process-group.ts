/**
 * Process-group termination for detached children.
 *
 * Commands run through a wrapper (sandbox-exec → zsh → npm → node …), so
 * signalling only the direct child leaves the real work running. Children that
 * must be stoppable are spawned `detached: true` (own process group) and are
 * stopped here: SIGTERM to the group, then SIGKILL after a grace period.
 */

import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";

import {
  describeCut,
  startLearnedDeadline,
  type DurationOutcome,
  type LearnedDeadlineSpec
} from "../utils/learned-deadline.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

const DEFAULT_KILL_GRACE_MS = 1200;
/**
 * Wait past the kill grace for `close` before a child that cannot be reaped is settled anyway.
 * @provenance cap
 */
const UNREAPABLE_CHILD_BACKSTOP_MS = 2_000;

/** `taskkill` arguments that end a process and its children: polite for SIGTERM, forced otherwise. */
export function windowsTaskkillArgs(pid: number, signal: NodeJS.Signals): string[] {
  return ["/PID", String(pid), "/T", ...(signal === "SIGTERM" ? [] : ["/F"])];
}

/** Windows has no negative-pid groups: the tree under `pid` goes through `taskkill`. */
function killWindowsTree(pid: number, signal: NodeJS.Signals): boolean {
  try {
    const killer = spawn("taskkill", windowsTaskkillArgs(pid, signal), {
      stdio: "ignore",
      windowsHide: true
    });
    killer.on("error", (error) =>
      noteSuppressedError("process-group.taskkill", error, "best-effort")
    );
    killer.unref();
    return true;
  } catch (error) {
    noteSuppressedError("process-group.taskkill", error, "best-effort");
    return false;
  }
}

/** Signal a whole process group (a process tree on Windows). `false` when the group is already gone. */
export function signalProcessGroup(
  pid: number,
  signal: NodeJS.Signals,
  platform: NodeJS.Platform = process.platform
): boolean {
  if (platform === "win32") return killWindowsTree(pid, signal);
  try {
    process.kill(-pid, signal);
    return true;
  } catch (error) {
    // ESRCH = the group already exited: the expected outcome of a late kill.
    const code = (error as { code?: unknown } | null)?.code;
    if (code !== "ESRCH") {
      console.warn(`[process-group] ${signal} to group ${pid} failed.`, error);
    }
    return false;
  }
}

export function killProcessGroup(pid: number | undefined, graceMs = DEFAULT_KILL_GRACE_MS): void {
  if (typeof pid !== "number" || !Number.isFinite(pid) || pid <= 0) return;
  if (!signalProcessGroup(pid, "SIGTERM")) return;
  const timer = setTimeout(() => signalProcessGroup(pid, "SIGKILL"), graceMs);
  timer.unref?.();
}

/**
 * Detached groups that have not exited yet. A detached child is not tied to its
 * parent: when this process exits first (app quit, test worker teardown)
 * nothing would ever stop it. The exit hook kills them.
 */
const liveGroups = new Set<number>();
let exitHookInstalled = false;

/** SIGKILL every group still running; synchronous, so it is safe in an `exit` handler. */
export function killLiveProcessGroups(): void {
  for (const pid of liveGroups) signalProcessGroup(pid, "SIGKILL");
  liveGroups.clear();
}

/**
 * Register a `detached: true` child so it cannot outlive this process. Call the
 * returned release once the child has exited, not when its stop was requested.
 */
export function trackProcessGroup(pid: number | undefined): () => void {
  if (typeof pid !== "number") return () => {};
  if (!exitHookInstalled) {
    exitHookInstalled = true;
    process.once("exit", killLiveProcessGroups);
  }
  liveGroups.add(pid);
  return () => {
    liveGroups.delete(pid);
  };
}

export interface ProcessGroupExecOptions {
  env?: NodeJS.ProcessEnv | undefined;
  cwd?: string | undefined;
  /**
   * Wall-clock limit in ms, or a learned deadline (`utils/learned-deadline.ts`;
   * its `priorMs` applies until samples exist). The group is stopped (SIGTERM,
   * then SIGKILL) when it passes; a learned cut names itself in the message.
   */
  timeout: number | LearnedDeadlineSpec;
  signal?: AbortSignal | undefined;
  maxBuffer?: number | undefined;
  /** Test seam — production uses the default kill grace. */
  killGraceMs?: number | undefined;
  /** Written to stdin, which is then closed — for requests that must not appear in the process list. */
  input?: string | undefined;
  /** Live stderr text as it arrives (progress lines); it is still collected into `stderr`. */
  onStderr?: ((chunk: string) => void) | undefined;
}

/** Collects the child's output as it arrives; `onOverflow` fires once it passes `maxBuffer`. */
function captureOutput(
  child: ChildProcess,
  maxBuffer: number,
  onStderr: ProcessGroupExecOptions["onStderr"],
  onOverflow: () => void
): { stdout: string; stderr: string } {
  const output = { stdout: "", stderr: "" };
  const onChunk = (chunk: string, which: "stdout" | "stderr"): void => {
    if (which === "stdout") output.stdout += chunk;
    else {
      output.stderr += chunk;
      onStderr?.(chunk);
    }
    if (output.stdout.length + output.stderr.length > maxBuffer) onOverflow();
  };
  // Decoded as streams: a multibyte character split across two chunks stays whole.
  child.stdout?.setEncoding("utf8").on("data", (chunk: string) => onChunk(chunk, "stdout"));
  child.stderr?.setEncoding("utf8").on("data", (chunk: string) => onChunk(chunk, "stderr"));
  return output;
}

function feedInput(child: ChildProcess, input: string): void {
  if (!child.stdin) return;
  // A child that exits without reading its stdin raises EPIPE here; its exit code tells the story.
  child.stdin.on("error", (error) =>
    noteSuppressedError("process-group.stdin", error, "best-effort")
  );
  child.stdin.end(input);
}

function commandFailure(
  file: string,
  args: readonly string[],
  ending: NodeJS.Signals | string,
  output: { stderr: string }
): Error {
  return new Error(`Command failed: ${file} ${args.join(" ")} (${ending})\n${output.stderr}`);
}

/**
 * `execFile` for host helpers (Quick Look, sips, LibreOffice) that must never
 * outlive their caller. Unlike `execFile`'s timeout — SIGTERM to the direct
 * child only, never escalated, gone when this process exits — the helper runs
 * in its own process group, and timeout, abort, overflow and spawn errors all
 * stop the whole group with SIGKILL escalation. The promise settles only after
 * the child has exited, so a caller's `finally` cleanup never races a live
 * process writing into the directory it removes.
 */
export function execFileInProcessGroup(
  file: string,
  args: readonly string[],
  options: ProcessGroupExecOptions
): Promise<{ stdout: string; stderr: string }> {
  const graceMs = options.killGraceMs ?? DEFAULT_KILL_GRACE_MS;
  const maxBuffer = options.maxBuffer ?? 1024 * 1024;
  const learned =
    typeof options.timeout === "number" ? undefined : startLearnedDeadline(options.timeout);
  const timeoutMs = learned?.deadline.ms ?? (options.timeout as number);
  let ended: DurationOutcome = "error";
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(new Error(`${path.basename(file)} cancelled before start`));
      return;
    }
    const child = spawn(file, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: [options.input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
      detached: true
    });
    const pid = child.pid;
    const release = trackProcessGroup(pid);
    let failure: Error | null = null;
    let settled = false;
    let backstop: NodeJS.Timeout | undefined;
    const settle = (): void => {
      if (settled) return;
      settled = true;
      learned?.settle(ended);
      clearTimeout(timer);
      if (backstop) clearTimeout(backstop);
      options.signal?.removeEventListener("abort", onAbort);
      release();
      const { stdout, stderr } = output;
      if (failure) {
        Object.assign(failure, { stdout, stderr });
        reject(failure);
      } else resolve({ stdout, stderr });
    };
    const stop = (reason: Error): void => {
      if (failure) return;
      failure = reason;
      killProcessGroup(pid, graceMs);
      // `close` follows the SIGKILL; the backstop only guards a child that
      // cannot be reaped, so the caller is never left waiting forever.
      backstop = setTimeout(settle, graceMs + UNREAPABLE_CHILD_BACKSTOP_MS);
      backstop.unref?.();
    };
    const onAbort = (): void => stop(new Error(`${path.basename(file)} cancelled`));
    const timer = setTimeout(() => {
      if (!failure) ended = "timeout";
      const cut = learned ? ` (${describeCut(learned.deadline)})` : "";
      stop(new Error(`${path.basename(file)} timed out after ${timeoutMs} ms${cut}`));
    }, timeoutMs);
    options.signal?.addEventListener("abort", onAbort, { once: true });
    const output = captureOutput(child, maxBuffer, options.onStderr, () =>
      stop(new Error(`${path.basename(file)} exceeded maxBuffer`))
    );
    if (options.input !== undefined) feedInput(child, options.input);
    child.on("error", (error) => {
      failure ??= error;
      if (typeof pid === "number") signalProcessGroup(pid, "SIGKILL");
      settle();
    });
    child.on("close", (code, signal) => {
      if (!failure) {
        // A group killed from outside (no exit code) says nothing about the duration.
        if (code !== null) ended = "ok";
        if (code !== 0) failure = commandFailure(file, args, signal ?? `exit ${code}`, output);
      }
      settle();
    });
  });
}
