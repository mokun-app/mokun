import {
  startLearnedDeadline,
  type DeadlineBounds,
  type OpClass,
  type ResolvedDeadline
} from "./learned-deadline.js";

/**
 * Deadline guard for latency-sensitive paths.
 *
 * Interactive flows (per-submit memory retrieval, chat intent fallback,
 * hybrid recall) must DEGRADE when a dependency is slow — never block the
 * submit. Every such call site races the work against a deadline through this
 * one helper instead of hand-rolling Promise.race timers: the losing promise
 * keeps running in the background (warming caches/models for the next turn)
 * and its eventual rejection is absorbed so it can never surface as an
 * unhandled rejection after the caller has moved on.
 */
export async function withDeadline<T, F>(
  promise: Promise<T>,
  deadlineMs: number,
  fallback: F
): Promise<T | F> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Settle rejections into a value so a loss-after-timeout stays handled.
  const guarded = promise.then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error })
  );
  try {
    const result = await Promise.race([
      guarded,
      new Promise<"deadline">((resolve) => {
        timer = setTimeout(() => resolve("deadline"), deadlineMs);
        (timer as { unref?: () => void }).unref?.();
      })
    ]);
    if (result === "deadline") return fallback;
    if (!result.ok) throw result.error;
    return result.value;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

const CUT = Symbol("deadline-cut");

/**
 * Safety cap of a fail-open call's learned deadline, as a multiple of its prior (what a stalled peer may cost it).
 * @provenance cap
 */
const FAIL_OPEN_CEILING_FACTOR = 3;

/**
 * Bounds for a call that falls back when it misses its deadline. The floor is
 * the prior: a deadline only matters once exceeded, and a shorter one would
 * cut a cold start that the prior was sized for.
 */
export function failOpenBounds(priorMs: number): DeadlineBounds {
  return { floorMs: priorMs, ceilingMs: priorMs * FAIL_OPEN_CEILING_FACTOR, priorMs };
}

/**
 * {@link withDeadline} with a learned deadline: the class's recent durations
 * set how long to wait (`utils/learned-deadline.ts`), and the outcome — success
 * time, the deadline that cut the call, or a failure — feeds the next
 * decision. `onCut` runs when the deadline expired and the fallback is used.
 */
export async function withLearnedDeadline<T, F>(
  key: OpClass,
  bounds: DeadlineBounds,
  run: () => Promise<T>,
  fallback: F,
  onCut?: (deadline: ResolvedDeadline) => void
): Promise<T | F> {
  const learned = startLearnedDeadline({ key, ...bounds });
  try {
    const result = await withDeadline(run(), learned.deadline.ms, CUT);
    if (result === CUT) {
      learned.settle("timeout");
      onCut?.(learned.deadline);
      return fallback;
    }
    learned.settle("ok");
    return result;
  } catch (error) {
    learned.settle("error");
    throw error;
  }
}

/** The rejection of a timer-based cut: `AbortSignal.timeout`, a Playwright wait. */
export function isTimeoutError(error: unknown): boolean {
  return (error as { name?: unknown } | null)?.name === "TimeoutError";
}

/**
 * Run a call that enforces the deadline itself (a fetch under `AbortSignal.timeout`,
 * a Playwright call with `timeout`) and learn from how it ended. Only a
 * {@link isTimeoutError} rejection counts as a cut; a user abort or any other
 * failure says nothing about how long a success takes and is rethrown unrecorded.
 * A `configuredMs` the user set is authoritative: it is used as given and not measured.
 */
export async function withLearnedRequest<T>(
  key: OpClass,
  bounds: DeadlineBounds,
  run: (deadlineMs: number) => Promise<T>,
  configuredMs?: number
): Promise<T> {
  if (configuredMs !== undefined) return await run(configuredMs);
  const learned = startLearnedDeadline({ key, ...bounds });
  try {
    const result = await run(learned.deadline.ms);
    learned.settle("ok");
    return result;
  } catch (error) {
    learned.settle(isTimeoutError(error) ? "timeout" : "error");
    throw error;
  }
}
