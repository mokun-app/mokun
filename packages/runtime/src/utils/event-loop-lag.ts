/**
 * Event-loop lag monitor, under the session-timing gate.
 *
 * Wall time of an async op does not say how long it blocked the loop; this
 * does. Two views, same `[session-timing] <op> <ms>ms` format:
 * - `loop.delay.p99 <ms>ms max=<ms> p50=<ms>`: periodic distribution of the
 *   loop delay (`monitorEventLoopDelay`, timer period subtracted).
 * - `loop.block <ms>ms cause=<label> cause_ms=<ms> cause_n=<count> unattributed_ms=<ms>`: one line
 *   per tick that fired later than the threshold; the cause is the label whose
 *   synchronous sections (`blocking-sections.ts`) summed the most time inside
 *   that window, else `unknown` (native work, GC, or an uninstrumented
 *   synchronous section).
 */

import { monitorEventLoopDelay } from "node:perf_hooks";

import { takeHeaviestBlockingSection } from "./blocking-sections.js";
import { sessionTimingEnabled } from "./session-timing.js";

export interface EventLoopLagOptions {
  /** Test seam — production uses the defaults. A tick later than this many ms is a block (default 50). */
  blockThresholdMs?: number;
  /** Test seam — production uses the defaults. Drift-timer period (default 20). */
  tickMs?: number;
  /** Test seam — production uses the defaults. Distribution summary period (default 30 000). */
  summaryEveryMs?: number;
  /** Test seam — production uses the defaults. `monitorEventLoopDelay` resolution (default 10). */
  resolutionMs?: number;
}

/**
 * Nanoseconds in a millisecond.
 * @provenance derived
 */
const NS_PER_MS = 1e6;

/** Starts the monitor; returns its stop function (a no-op when the diagnostic is off). */
export function startEventLoopLagMonitor(options: EventLoopLagOptions = {}): () => void {
  if (!sessionTimingEnabled()) return () => {};
  const threshold = options.blockThresholdMs ?? 50;
  const tickMs = options.tickMs ?? 20;
  const resolution = options.resolutionMs ?? 10;
  const histogram = monitorEventLoopDelay({ resolution });
  histogram.enable();

  let expected = performance.now() + tickMs;
  const tick = (): void => {
    const lag = performance.now() - expected;
    const cause = takeHeaviestBlockingSection();
    if (lag >= threshold) {
      const label = cause?.label ?? "unknown";
      const causeMs = Math.round(cause?.ms ?? 0);
      // Lag no registered section explains: plain JS, GC or native work around the cause.
      const unattributedMs = Math.max(0, Math.round(lag) - causeMs);
      console.error(
        `[session-timing] loop.block ${Math.round(lag)}ms cause=${label} cause_ms=${causeMs} cause_n=${cause?.count ?? 0} unattributed_ms=${unattributedMs}`
      );
    }
    expected = performance.now() + tickMs;
    ticker = setTimeout(tick, tickMs);
    ticker.unref();
  };
  let ticker = setTimeout(tick, tickMs);
  ticker.unref();

  const toMs = (ns: number): number => Math.max(0, Math.round(ns / NS_PER_MS - resolution));
  const summarize = (): void => {
    if (histogram.count > 0) {
      console.error(
        `[session-timing] loop.delay.p99 ${toMs(histogram.percentile(99))}ms ` +
          `max=${toMs(histogram.max)} p50=${toMs(histogram.percentile(50))}`
      );
    }
    histogram.reset();
  };
  const summaryTimer = setInterval(summarize, options.summaryEveryMs ?? 30_000);
  summaryTimer.unref();

  return () => {
    clearTimeout(ticker);
    clearInterval(summaryTimer);
    histogram.disable();
  };
}
