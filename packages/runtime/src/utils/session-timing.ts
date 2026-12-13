/**
 * Wall-time marks for the session open/switch/list pipeline.
 *
 * Set MOKUN_SESSION_TIMING=1 to log `[session-timing] <op> <ms>ms start=<ISO>
 * session=<id>` from the runtime side (through `logRuntimeEvent`, so the line
 * carries the runtime-log stamp); the Swift client logs the same prefix
 * (`SessionTiming`), so one interactive switch correlates across both halves of
 * the IPC boundary. `scripts/session-timing-summary.mjs` reads both.
 * Off by default — the gate is read per call and costs one env lookup.
 *
 * The same gate enables the event-loop view (`event-loop-lag.ts`,
 * `sqlite-op-timing.ts`): `loop.delay.p99 <ms>ms max=<ms> p50=<ms>` every
 * 30 s, `loop.block <ms>ms cause=<label> cause_ms=<ms> cause_n=<count>
 * unattributed_ms=<ms>` per
 * blocked tick and
 * `sqlite.<label> <ms>ms sql="…"` per slow statement. A synchronous
 * `timeSessionOp` is blocking time by definition and so a `cause` candidate;
 * `timeSessionOpAsync` is wall time only and is not.
 */

import { noteBlockingSection } from "./blocking-sections.js";
import { logRuntimeEvent } from "./runtime-log.js";

const TIMING_FLAG = "MOKUN_SESSION_TIMING";

/** What the op ran for: the chat (`sessionId`) or any other scalar worth correlating (a project hash). */
export type SessionTimingContext = { sessionId?: string } & Record<
  string,
  string | number | undefined
>;

export function sessionTimingEnabled(): boolean {
  return process.env[TIMING_FLAG] === "1";
}

function logSessionOp(
  op: string,
  startedAt: Date,
  ms: number,
  context: SessionTimingContext | undefined
): void {
  const { sessionId, ...rest } = context ?? {};
  // stderr: stdout of `gui run` is the client's ready-line pipe.
  logRuntimeEvent("session-timing", `${op} ${Math.round(ms)}ms`, {
    start: startedAt.toISOString(),
    session: sessionId,
    ...rest
  });
}

/** Runs `fn`, logging its wall time when the diagnostic is on. */
export function timeSessionOp<T>(op: string, fn: () => T, context?: SessionTimingContext): T {
  if (!sessionTimingEnabled()) return fn();
  const startedAt = new Date();
  const startedMs = performance.now();
  try {
    return fn();
  } finally {
    const ms = performance.now() - startedMs;
    noteBlockingSection(op, ms);
    logSessionOp(op, startedAt, ms, context);
  }
}

/** `timeSessionOp` for background jobs kicked off by a save or switch. */
export async function timeSessionOpAsync<T>(
  op: string,
  fn: () => Promise<T>,
  context?: SessionTimingContext
): Promise<T> {
  if (!sessionTimingEnabled()) return fn();
  const startedAt = new Date();
  const startedMs = performance.now();
  try {
    return await fn();
  } finally {
    logSessionOp(op, startedAt, performance.now() - startedMs, context);
  }
}
