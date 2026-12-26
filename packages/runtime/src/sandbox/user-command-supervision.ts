/**
 * Deadline, cancel, output and exit of one spawned user-project command, and
 * the process groups of those still running.
 */
import { signalProcessGroup, killProcessGroup } from "../platform/process-group.js";
import type { Readable } from "node:stream";
import type { ChildProcess } from "node:child_process";
import type { UserCommandResult } from "./run-user-command.js";

/**
 * Share of the deadline a command must have been silent at the cut to count as
 * stalled rather than slow: a run that printed within the last half is still
 * making progress.
 * @provenance design
 */
const STALL_SILENT_FRACTION = 0.5;

/**
 * Output kept per stream, the end of it: a chatty build or test run must not
 * grow the host's memory for as long as its deadline allows.
 * @provenance cap
 */
const COMMAND_OUTPUT_TAIL_CHARS = 8 * 1024 * 1024;
/**
 * How long the pipes may stay open after the command itself exited, before the
 * run is settled: a process it left behind holds them, and `close` never comes.
 * @provenance design
 */
const EXIT_DRAIN_GRACE_MS = 2_000;

/** Process groups of the commands running now; a detached group outlives the host unless stopped. */
const liveCommands = new Set<number>();

/** SIGKILL every user-project command still running; part of the host's exit disposal. */
export function killLiveUserCommands(): void {
  for (const pid of liveCommands) signalProcessGroup(pid, "SIGKILL");
  liveCommands.clear();
}

/** The last `COMMAND_OUTPUT_TAIL_CHARS` of a stream, decoded whole across chunk borders. */
function collectTail(stream: Readable | null, onOutput: () => void): () => string {
  let text = "";
  stream?.setEncoding("utf8").on("data", (chunk: string) => {
    onOutput();
    text += chunk;
    if (text.length > 2 * COMMAND_OUTPUT_TAIL_CHARS) text = text.slice(-COMMAND_OUTPUT_TAIL_CHARS);
  });
  return () => text.slice(-COMMAND_OUTPUT_TAIL_CHARS);
}

interface SupervisedRun {
  timeoutMs: number;
  abortSignal: AbortSignal | undefined;
  finish: (
    value: UserCommandResult | null,
    ended?: "ok" | "timeout" | "stalled" | "error",
    silentMs?: number
  ) => void;
}

/** Deadline, cancel, output and exit of one spawned command; `finish` is called once it is decided. */
export function superviseCommand(child: ChildProcess, run: SupervisedRun): void {
  const { timeoutMs, abortSignal, finish } = run;
  const pid = child.pid;
  if (typeof pid === "number") liveCommands.add(pid);
  let lastOutputAt = Date.now();
  const noteOutput = (): void => {
    lastOutputAt = Date.now();
  };
  const stdout = collectTail(child.stdout, noteOutput);
  const stderr = collectTail(child.stderr, noteOutput);
  let drain: NodeJS.Timeout | undefined;
  const timer = setTimeout(() => {
    killProcessGroup(pid, 0);
    const silentMs = Date.now() - lastOutputAt;
    const stalled = silentMs >= timeoutMs * STALL_SILENT_FRACTION;
    finish(null, stalled ? "stalled" : "timeout", stalled ? silentMs : undefined);
  }, timeoutMs);
  const onAbort = (): void => {
    clearTimeout(timer);
    killProcessGroup(pid);
    finish(null);
  };
  abortSignal?.addEventListener("abort", onAbort, { once: true });
  const release = (): void => {
    clearTimeout(timer);
    if (drain) clearTimeout(drain);
    abortSignal?.removeEventListener("abort", onAbort);
    if (typeof pid === "number") liveCommands.delete(pid);
  };
  const complete = (code: number | null): void => {
    release();
    finish({ code: code ?? 1, stdout: stdout(), stderr: stderr() }, "ok");
  };
  child.on("error", () => {
    release();
    finish(null);
  });
  child.on("exit", (code) => {
    clearTimeout(timer);
    drain = setTimeout(() => {
      killProcessGroup(pid);
      child.stdout?.destroy();
      child.stderr?.destroy();
      complete(code);
    }, EXIT_DRAIN_GRACE_MS);
  });
  child.on("close", complete);
}
