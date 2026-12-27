/**
 * Pure rules of a due occurrence: a schedule slot or a folder file that fired
 * and has not started yet. The ledger remembers it; these say when to try
 * again, what a start's answer means for it and when a file is complete.
 */

import { DEFAULT_MAX_SETTLE_WAIT_MS } from "../../tools/workspace/workspace-change-feed.js";
import { problemsAreTransient, transientProblemsOf, type PreflightProblem } from "./preflight.js";
import { isUnattendedStart, type AgentRunStartKind, type StartWaitReason } from "./run-policy.js";

/**
 * Period of the coarse check that notices a wall-clock jump and refreshes the
 * lock heartbeat. A sleeping Mac stops the timers' monotonic clock but not the
 * wall clock, so after wake the check sees far more wall time than it waited.
 * @provenance design Wake-up latency of a missed slot against idle wake-ups; one tick every 30 s costs nothing.
 */
export const CHECK_INTERVAL_MS = 30_000;

/**
 * Wall time beyond the interval that counts as a jump: one more interval, so
 * a stalled event loop (GC, load) does not read as a sleep. A false alarm is
 * harmless — the reconcile is idempotent.
 * @provenance design One check interval.
 */
export const JUMP_TOLERANCE_MS = CHECK_INTERVAL_MS;

/**
 * Wait after the first failed attempt; doubles per failure.
 * @provenance design One tick of the scheduler's coarse check: a retry cannot be sooner than the tick that serves it.
 */
export const FIRST_RETRY_MS = 30_000;
/** @provenance design A permanently blocked agent (model down for hours) is probed at most every half hour. */
export const MAX_RETRY_MS = 30 * 60_000;

/** Wait before the next attempt after `failures` failed ones (>= 1). */
export function retryDelayMs(failures: number): number {
  let delay = FIRST_RETRY_MS;
  for (let failed = 1; failed < failures && delay < MAX_RETRY_MS; failed++) delay *= 2;
  return Math.min(delay, MAX_RETRY_MS);
}

/**
 * A file is handed to a run once its size and mtime were the same at two looks
 * this far apart.
 * @provenance derived The longest burst the workspace change feed waits for: a writer silent for that long is done.
 */
export const FILE_STABLE_MS = DEFAULT_MAX_SETTLE_WAIT_MS;

export interface LookedSignature {
  size: number;
  mtimeMs: number;
  /** Epoch ms of the first look that saw this size and mtime. */
  lookedAt: number;
}

/** The file looks the same as at the earlier look, which lies a settle window back. */
export function fileIsStable(
  earlier: LookedSignature,
  current: { size: number; mtimeMs: number },
  now: number
): boolean {
  return (
    earlier.size === current.size &&
    earlier.mtimeMs === current.mtimeMs &&
    now - earlier.lookedAt >= FILE_STABLE_MS
  );
}

export type StartAnswer =
  | { status: "started" }
  /** An unattended start that waits its turn (`decideRunStart`); the due occurrence is the record. */
  | { status: "deferred"; reason: StartWaitReason }
  | { status: "blocked"; reason: string; problems: readonly PreflightProblem[] }
  /** The start belongs to another runtime: it can never run here. */
  | { status: "refused" };

export type DueStep =
  /** The occurrence started: forget it. */
  | { action: "done" }
  /** Keep it and try again later; `reason` is shown. */
  | { action: "retry"; reason: string }
  /** It cannot run until the user changes something, and a later occurrence will serve instead. */
  | { action: "drop" };

/**
 * Whether a refused start's due occurrence waits for another attempt: the
 * launcher then records nothing (the occurrence is the record, and the
 * scheduler writes the one note when it expires). A configuration problem is
 * recorded once, whoever retries.
 */
export function blockIsRetried(kind: AgentRunStartKind, problems: readonly PreflightProblem[]) {
  return isUnattendedStart(kind) && problemsAreTransient(problems);
}

/**
 * What a start's answer means for a due occurrence. A waiting agent and a
 * problem that passes by itself keep it. A configuration problem drops a
 * recurring schedule slot (the user sees the blocked record; the next slot
 * decides) but keeps what has no later occurrence — a `once` slot, a folder file.
 */
export function dueStep(answer: StartAnswer, recurringSlot: boolean): DueStep {
  if (answer.status === "started") return { action: "done" };
  if (answer.status === "refused") return { action: "drop" };
  if (answer.status === "deferred") return { action: "retry", reason: answer.reason };
  if (problemsAreTransient(answer.problems) || !recurringSlot) {
    return { action: "retry", reason: answer.reason };
  }
  return { action: "drop" };
}

/**
 * What held a slot back for as long as it was due, when the slot expires at `now`: the problems of
 * its last attempt, if the scheduler was still serving it then. A retry overdue by more than a
 * wall-clock jump means nothing was running, and the slot is only missed; a slot that waited its
 * turn (`agent_busy`, `lane_busy`) or has a problem the user must fix is not blocked either.
 */
export function blockedUntilExpiry(
  due: { lastReason?: string; nextAttemptAt: number },
  now: number
): PreflightProblem[] {
  if (now - due.nextAttemptAt > CHECK_INTERVAL_MS + JUMP_TOLERANCE_MS) return [];
  return transientProblemsOf(due.lastReason ?? "");
}

/** `error` of the skipped record a slot leaves when it expired without running. */
export function expiredSlotReason(lastReason: string | undefined): string {
  return lastReason ? `missed:${lastReason}` : "missed";
}

/** What `expiredSlotReason` made of a cause; the cause itself when it is not one. */
function expiredSlotCause(error: string): string {
  return error === "missed"
    ? ""
    : error.startsWith("missed:")
      ? error.slice("missed:".length)
      : error;
}

/** The latest occurrence that did not run and why: a code and its subject (worded on the wire). */
export interface DidNotRun {
  code: string;
  subject?: string;
  /** Epoch ms of the occurrence (the slot's time, else when it was refused). */
  at: number;
}

/**
 * The first cause of a skipped or blocked record. A cause is a `blockedReason`
 * list (`code:subject; code:subject`) or a bare code (`agent_busy`, `lane_busy`,
 * `start_failed`); a slot that expired without a cause is `missed`. A pause is
 * the user's own choice, not news.
 */
export function didNotRunOf(run: {
  status: string;
  error?: string;
  problems?: ReadonlyArray<{ code: string; subject?: string }>;
  startedAt: number;
  scheduledFor?: string;
}): DidNotRun | undefined {
  if (run.status !== "skipped" && run.status !== "blocked") return undefined;
  if (run.error === "paused") return undefined;
  const slot = run.scheduledFor ? Date.parse(run.scheduledFor) : Number.NaN;
  const at = Number.isNaN(slot) ? run.startedAt : slot;
  const problem = run.problems?.[0];
  if (problem) {
    return { code: problem.code, ...(problem.subject ? { subject: problem.subject } : {}), at };
  }
  const cause = expiredSlotCause(run.error ?? "").split("; ")[0] ?? "";
  const colon = cause.indexOf(":");
  const code = colon < 0 ? cause : cause.slice(0, colon);
  const subject = colon < 0 ? "" : cause.slice(colon + 1);
  return { code: code || "missed", ...(subject ? { subject } : {}), at };
}
