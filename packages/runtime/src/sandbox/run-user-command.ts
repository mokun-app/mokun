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
import { currentToolCallSignal } from "../utils/tool-call-context.js";
import {
  getShellSandboxRuntimeConfig,
  resolveShellSpawnPlan,
  type ShellContainment
} from "./index.js";
import {
  describeCut,
  startLearnedDeadline,
  type LearnedDeadlineSpec,
  type LearnedRun
} from "../utils/learned-deadline.js";
import { buildUserToolEnv, findUserTool, isExecutableFile } from "../platform/user-tool-env.js";
import { toError, unknownErrorMessage } from "../utils/unknown-error.js";
import { superviseCommand } from "./user-command-supervision.js";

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

/** The outcome of a settled run, from how it ended. */
function commandOutcome(
  result: UserCommandResult | null,
  ended: "ok" | "timeout" | "stalled" | "error",
  run: {
    learned: LearnedRun | undefined;
    silentMs: number | undefined;
    declined: string | undefined;
    containment: ShellContainment | undefined;
  }
): UserCommandOutcome {
  const { learned, silentMs, declined, containment } = run;
  const timedOut = ended === "timeout" || ended === "stalled";
  return {
    result,
    timedOut,
    ...(ended === "stalled" ? { stalled: true } : {}),
    ...(timedOut && learned ? { cut: describeCut(learned.deadline, silentMs) } : {}),
    ...(declined ? { declined } : {}),
    ...(containment ? { containment } : {})
  };
}

/** Why a planned command must not start: no OS sandbox contains it, or it cannot be found. */
function planRefusal(
  plan: ReturnType<typeof resolveShellSpawnPlan>,
  command: string,
  cwd: string
): "uncontained" | "unrunnable" | undefined {
  // An unattended run never reaches the ask policy a shell command would,
  // so without OS containment it does not start. `mode: off` is the user's
  // own decision to run unsandboxed everywhere.
  if (!plan.sandboxed && getShellSandboxRuntimeConfig().mode !== "off") return "uncontained";
  if (plan.sandboxed && !commandResolves(command, cwd, plan.env)) return "unrunnable";
  return undefined;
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
      resolve(commandOutcome(value, ended, { learned, silentMs, declined, containment }));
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
      const refused = planRefusal(plan, command, cwd);
      if (refused) {
        if (refused === "uncontained") finish(null, "error", NO_SANDBOX_DECLINE);
        else finish(null);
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

/** Output, `maxBuffer`, deadline and exit of one contained exec; `finish` takes the first verdict. */
function superviseContainedExec(
  child: ChildProcess,
  run: {
    file: string;
    args: string[];
    timeoutMs: number | undefined;
    maxBuffer: number;
    learned: LearnedRun | undefined;
    finish: (
      error: Error | null,
      stdout: string,
      stderr: string,
      ended?: "ok" | "timeout" | "error"
    ) => void;
  }
): void {
  const { file, args, timeoutMs, maxBuffer, learned, finish } = run;
  let stdout = "";
  let stderr = "";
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
    if (code === 0) {
      finish(null, stdout, stderr, "ok");
      return;
    }
    finish(new Error(`Command failed: ${file} ${args.join(" ")}\n${stderr}`), stdout, stderr, "ok");
  });
}

/**
 * argv execFile for the git tool's reads, spawned as the shell tools' plan says:
 * inside the OS sandbox, or directly where there is none. The plan never grants
 * network; the filesystem follows the runtime sandbox config. The caller
 * hardens the argv for the passthrough case (`tools/git/git-read.ts`).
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
        config: { fullNetwork: false, localServers: false, dockerAccess: false }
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
      superviseContainedExec(child, {
        file,
        args,
        timeoutMs,
        maxBuffer: options.maxBuffer ?? 1024 * 1024,
        learned,
        finish
      });
    } catch (error) {
      finish(toError(error), "", "");
    }
  });
}
