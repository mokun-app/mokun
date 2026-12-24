/**
 * The one spawn path for user-project CLIs (npm, tsc, eslint, prisma, next, …).
 *
 * `login-shell-env.ts` owns WHY the environment must be enriched; this module is
 * WHERE that happens for every verifier and bootstrap command, so a spawn site
 * cannot opt out by accident.
 *
 * Failure class this prevents: three near-identical private `runCommand` copies
 * each spawned with raw `process.env`. From a Dock-launched app that PATH is the
 * launchd baseline, so every one of them died with `env: node: No such file or
 * directory` — and because the QA gate blocks completion on those checks, a gate
 * that could never pass discarded the model's finished work instead of shipping
 * it. One unusable PATH cost four completed answers in a single session.
 */

import { AsyncLocalStorage } from "node:async_hooks";
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import type { Readable } from "node:stream";

import { currentToolCallSignal } from "../utils/tool-call-context.js";
import {
  getShellSandboxRuntimeConfig,
  resolveShellSpawnPlan,
  type ShellContainment
} from "../tools/shell-sandbox/index.js";
import {
  describeCut,
  startLearnedDeadline,
  type LearnedDeadlineSpec,
  type LearnedRun
} from "../utils/learned-deadline.js";
import { killProcessGroup, signalProcessGroup } from "./process-group.js";
import { buildUserToolEnv, findUserTool, isExecutableFile } from "./user-tool-env.js";
import { toError, unknownErrorMessage } from "../utils/unknown-error.js";

/**
 * Cancellation for every user-project command started inside a scope. Verifier
 * code paths (project verify, runnable preflight, linters, tooling bootstrap)
 * do not thread a signal through each check; the harness opens one scope per
 * verification run and every `runUserCommand` beneath it stops — process group
 * and all — when the run is cancelled, instead of npm test/build running on
 * after the user pressed stop. A command a tool call starts takes that call's
 * signal when no scope is open.
 */
const commandAbortScope = new AsyncLocalStorage<AbortSignal>();

export function runWithUserCommandAbort<T>(signal: AbortSignal | undefined, fn: () => T): T {
  return signal ? commandAbortScope.run(signal, fn) : fn();
}

export interface UserCommandResult {
  code: number;
  stdout: string;
  stderr: string;
}

/**
 * Whether the spawn could find `command`. A wrapper that owns the exec (bwrap,
 * or the shell behind the macOS profile) reports a missing or non-executable
 * top-level command as an exit code (126/127), which reads as "executed and
 * failed"; checking up front keeps "did not execute" a `null` result on every
 * sandboxed platform, as a plain spawn ENOENT already is. The exit code itself
 * is never reinterpreted: a nested 126 (a script `npm test` calls without +x)
 * is a real failing verification.
 */
function commandResolves(command: string, cwd: string, env: NodeJS.ProcessEnv): boolean {
  if (/[\\/]/.test(command)) return isExecutableFile(path.resolve(cwd, command));
  return findUserTool(command, env) !== null;
}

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
function superviseCommand(child: ChildProcess, run: SupervisedRun): void {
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

/** A fixed deadline in ms, or a learned one (the spec's `priorMs` applies until samples exist). */
export type CommandDeadline = number | LearnedDeadlineSpec;

export interface UserCommandOutcome {
  result: UserCommandResult | null;
  /** The deadline cut the command (also `result === null`). */
  timedOut: boolean;
  /** The command had produced no output for most of the deadline (also `timedOut`): a hang, not a slow run. */
  stalled?: boolean;
  /** `cut at 4000 ms (learned)` — set when `timedOut`, for the caller's own wording. */
  cut?: string;
  /** Why the command was not started (also `result === null`): no OS sandbox contains it. */
  declined?: string;
  /** The OS sandbox that contained the run, so a caller can tell a denial from a failure. */
  containment?: ShellContainment;
}

const NO_SANDBOX_DECLINE = "not run: no OS sandbox";

/** Why a check did not run: the cut of a timeout, otherwise plain "unavailable". */
export function describeUnavailable(what: string, outcome: UserCommandOutcome): string {
  if (outcome.declined) return `${what} ${outcome.declined}`;
  return outcome.timedOut && outcome.cut
    ? `${what} timed out (${outcome.cut})`
    : `${what} unavailable`;
}

/**
 * Spawn a user-project command and collect its output.
 *
 * Resolves `null` when the command could not run at all (spawn error, timeout
 * kill) so callers can distinguish "did not execute" from "executed and failed"
 * — the QA gate needs that difference to avoid demanding evidence that this
 * workspace cannot produce.
 */
export async function runUserCommand(
  command: string,
  args: string[],
  cwd: string,
  deadline: CommandDeadline,
  extraEnv: Record<string, string> = {}
): Promise<UserCommandResult | null> {
  return (await runUserCommandDetailed(command, args, cwd, deadline, extraEnv)).result;
}

/**
 * {@link runUserCommand} that also says whether the deadline was what ended it.
 * `extraReadOnlyPaths`: host paths the command executes from that sit outside
 * `cwd` (a dependency root above the project); the Linux sandbox's private
 * `/tmp` would otherwise hide them.
 */
export function runUserCommandDetailed(
  command: string,
  args: string[],
  cwd: string,
  deadline: CommandDeadline,
  extraEnv: Record<string, string> = {},
  extraReadOnlyPaths: string[] = []
): Promise<UserCommandOutcome> {
  const learned: LearnedRun | undefined =
    typeof deadline === "number" ? undefined : startLearnedDeadline(deadline);
  const timeoutMs = learned?.deadline.ms ?? (deadline as number);
  const abortSignal = commandAbortScope.getStore() ?? currentToolCallSignal();
  return new Promise((resolve) => {
    let settled = false;
    let containment: ShellContainment | undefined;
    const finish = (
      value: UserCommandResult | null,
      ended: "ok" | "timeout" | "stalled" | "error" = "error",
      declined?: string,
      silentMs?: number
    ): void => {
      if (settled) return;
      settled = true;
      learned?.settle(ended);
      const timedOut = ended === "timeout" || ended === "stalled";
      resolve({
        result: value,
        timedOut,
        ...(ended === "stalled" ? { stalled: true } : {}),
        ...(timedOut && learned ? { cut: describeCut(learned.deadline, silentMs) } : {}),
        ...(declined ? { declined } : {}),
        ...(containment ? { containment } : {})
      });
    };
    if (abortSignal?.aborted) {
      finish(null);
      return;
    }
    try {
      // Verification/build commands execute project code — same untrusted
      // class as shell tools. Routing them through the sandbox plan owner
      // (TSEC-3) means the OS-containment decision is made in one place; on
      // macOS they run inside the same profile as shell tools, on platforms
      // with `require` and no adapter the spawn fails closed.
      const plan = resolveShellSpawnPlan({
        command: "",
        workspaceRoot: cwd,
        env: buildUserToolEnv({ CI: "1", ...extraEnv }),
        wrapCommand: (cmd) => cmd,
        transport: "pipe",
        directArgv: [command, ...args],
        extraReadOnlyPaths
      });
      containment = plan.containment;
      const binary = plan.argv[0];
      if (!binary) {
        finish(null);
        return;
      }
      // An unattended run never reaches the ask policy a shell command would,
      // so without OS containment it does not start. `mode: off` is the user's
      // own decision to run unsandboxed everywhere.
      if (!plan.sandboxed && getShellSandboxRuntimeConfig().mode !== "off") {
        finish(null, "error", NO_SANDBOX_DECLINE);
        return;
      }
      if (plan.sandboxed && !commandResolves(command, cwd, plan.env)) {
        finish(null);
        return;
      }
      // Own process group: a timeout or cancel stops the whole tree
      // (sandbox wrapper → shell → npm → node), not just the direct child.
      const child = spawn(binary, plan.argv.slice(1), {
        cwd,
        stdio: ["ignore", "pipe", "pipe"],
        env: plan.env,
        detached: true
      });
      superviseCommand(child, {
        timeoutMs,
        abortSignal,
        finish: (value, ended, silentMs) => finish(value, ended, undefined, silentMs)
      });
    } catch (error) {
      finish(null, "error", `not run: ${unknownErrorMessage(error)}`);
    }
  });
}

/**
 * argv execFile for git / similar CLIs, routed through the same OS sandbox
 * plan as shell tools. Default `fullNetwork: true` because remotes are the
 * job (push/fetch); filesystem still follows the runtime sandbox config.
 */
export function runContainedExecFile(
  file: string,
  args: string[],
  options: {
    cwd: string;
    timeout?: number;
    /** A learned deadline instead of the fixed `timeout`. */
    learn?: LearnedDeadlineSpec;
    maxBuffer?: number;
    extraEnv?: Record<string, string>;
    fullNetwork?: boolean;
  }
): Promise<{ stdout: string; stderr: string }> {
  const learned = options.learn ? startLearnedDeadline(options.learn) : undefined;
  const timeoutMs = learned?.deadline.ms ?? options.timeout;
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (
      error: Error | null,
      stdout: string,
      stderr: string,
      ended: "ok" | "timeout" | "error" = "error"
    ): void => {
      if (settled) return;
      settled = true;
      learned?.settle(ended);
      if (error) {
        const wrapped = error as Error & { stdout?: string; stderr?: string };
        wrapped.stdout = stdout;
        wrapped.stderr = stderr;
        reject(wrapped);
        return;
      }
      resolve({ stdout, stderr });
    };
    try {
      const plan = resolveShellSpawnPlan({
        command: "",
        workspaceRoot: options.cwd,
        env: buildUserToolEnv(options.extraEnv ?? {}),
        wrapCommand: (cmd) => cmd,
        transport: "pipe",
        directArgv: [file, ...args],
        config: { fullNetwork: options.fullNetwork !== false }
      });
      const binary = plan.argv[0];
      if (!binary) {
        finish(new Error("contained exec missing executable"), "", "");
        return;
      }
      const child = spawn(binary, plan.argv.slice(1), {
        cwd: options.cwd,
        env: plan.env,
        stdio: ["ignore", "pipe", "pipe"]
      });
      let stdout = "";
      let stderr = "";
      const maxBuffer = options.maxBuffer ?? 1024 * 1024;
      const onChunk = (which: "stdout" | "stderr", chunk: Buffer): void => {
        if (which === "stdout") stdout += chunk.toString();
        else stderr += chunk.toString();
        if (stdout.length + stderr.length > maxBuffer) {
          child.kill("SIGKILL");
          finish(new Error(`${file} exceeded maxBuffer`), stdout, stderr);
        }
      };
      child.stdout?.on("data", (chunk: Buffer) => onChunk("stdout", chunk));
      child.stderr?.on("data", (chunk: Buffer) => onChunk("stderr", chunk));
      const timer =
        typeof timeoutMs === "number"
          ? setTimeout(() => {
              child.kill("SIGKILL");
              const cut = learned ? ` (${describeCut(learned.deadline)})` : "";
              finish(new Error(`${file} timed out${cut}`), stdout, stderr, "timeout");
            }, timeoutMs)
          : null;
      child.on("error", (err) => {
        if (timer) clearTimeout(timer);
        finish(err, stdout, stderr);
      });
      child.on("close", (code) => {
        if (timer) clearTimeout(timer);
        if (settled) return;
        if (code === 0) {
          finish(null, stdout, stderr, "ok");
          return;
        }
        finish(
          new Error(`Command failed: ${file} ${args.join(" ")}\n${stderr}`),
          stdout,
          stderr,
          "ok"
        );
      });
    } catch (error) {
      finish(toError(error), "", "");
    }
  });
}
