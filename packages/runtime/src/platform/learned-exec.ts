/**
 * Subprocess calls whose duration varies per machine: the deadline is learned
 * (`utils/learned-deadline.ts`) instead of copied from a developer laptop. The
 * contained spawn paths take a {@link LearnedDeadlineSpec} directly
 * (`run-user-command.ts`); this module is the same for a plain host `execFile`
 * and names the git deadlines every git call site shares.
 */

import { execFile as execFileCallback, type ExecFileOptions } from "node:child_process";
import { promisify } from "node:util";

import {
  describeCut,
  opClass,
  resolveDeadline,
  sharedLatencyModel,
  startLearnedDeadline,
  type LearnedDeadlineSpec,
  type LearnedRun
} from "../utils/learned-deadline.js";

const execFilePromise = promisify(execFileCallback);

/**
 * Safety cap for a local git call (status, diff, worktree, commit): what a hung git may cost.
 * @provenance cap
 */
export const GIT_LOCAL_CEILING_MS = 120_000;
/**
 * Safety cap for a git or gh call that talks to a remote (push, PR, CI logs).
 * @provenance cap
 */
export const GIT_NETWORK_CEILING_MS = 300_000;

/** Deadline spec of one git operation (`op` is a fixed verb such as `status`, never an argument). */
export function gitDeadline(
  op: string,
  priorMs: number,
  ceilingMs = GIT_LOCAL_CEILING_MS
): LearnedDeadlineSpec {
  return { key: opClass("git", op), priorMs, ceilingMs };
}

/**
 * Safety cap for a git call that runs the user's hooks. A hook runs the
 * project's own checks, so one call may cost what the project's test run may
 * (`PROJECT_TEST_CEILING_MS`).
 * @provenance cap
 */
export const GIT_HOOK_CEILING_MS = 900_000;

/**
 * Deadline spec of a git operation that runs the user's hooks or talks to a
 * remote: the wait is the user's code's to set, so the call starts at
 * `startMs` and learning cannot shorten it. A hook that needs longer is cut
 * once; from then on the call waits for the estimator's headroom over the
 * slowest run seen, up to the hook cap. "Seen" is the estimator's window, and
 * a cut counts as a run of that length: one slow or hung call keeps the wait
 * raised for every repository on this machine until WINDOW_SAMPLES later calls
 * have pushed it out, across restarts. That only costs when a call hangs again.
 */
export function gitHookDeadline(op: string, startMs: number): LearnedDeadlineSpec {
  const key = opClass("git", op);
  const seenMs = sharedLatencyModel().worstCaseMs(key) ?? 0;
  const priorMs = Math.min(GIT_HOOK_CEILING_MS, Math.max(startMs, seenMs));
  return { key, priorMs, ceilingMs: GIT_HOOK_CEILING_MS, floorMs: priorMs };
}

/** The deadline the next call of `spec`'s class gets. */
export function upcomingDeadlineMs(spec: LearnedDeadlineSpec): number {
  return resolveDeadline(spec.key, {
    floorMs: spec.floorMs ?? spec.priorMs,
    ceilingMs: spec.ceilingMs,
    priorMs: spec.priorMs
  }).ms;
}

/** A rejected learned `execFile` that the harness killed at its deadline carries the cut here. */
export function harnessCutMs(error: unknown): number | undefined {
  const failure = error as { killed?: boolean; cutAfterMs?: unknown } | null;
  return failure?.killed === true && typeof failure.cutAfterMs === "number"
    ? failure.cutAfterMs
    : undefined;
}

/**
 * Settle `run` for a rejected node `execFile`: a killed call is a timeout (the
 * cut goes into its message and `cutAfterMs`), a non-zero exit still measures
 * how long the command takes, a spawn failure does not.
 */
export function settleExecFailure(run: LearnedRun, error: unknown): void {
  const failure = error as NodeJS.ErrnoException & { killed?: boolean; cutAfterMs?: number };
  if (failure.killed) {
    run.settle("timeout");
    failure.cutAfterMs = run.deadline.ms;
    failure.message = `${failure.message} (${describeCut(run.deadline)})`;
    return;
  }
  run.settle(typeof failure.code === "number" ? "ok" : "error");
}

/** `execFile` on the host with a learned deadline; a cut call rejects with `killed` set and the cut in the message. */
export async function execFileLearned(
  file: string,
  args: readonly string[],
  options: Omit<ExecFileOptions, "timeout" | "encoding">,
  learn: LearnedDeadlineSpec
): Promise<{ stdout: string; stderr: string }> {
  const run = startLearnedDeadline(learn);
  try {
    const result = await execFilePromise(file, [...args], {
      ...options,
      encoding: "utf8",
      timeout: run.deadline.ms
    });
    run.settle("ok");
    return { stdout: result.stdout, stderr: result.stderr };
  } catch (error) {
    settleExecFailure(run, error);
    throw error;
  }
}
