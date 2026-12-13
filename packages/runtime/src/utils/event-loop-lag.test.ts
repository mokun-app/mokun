import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { startEventLoopLagMonitor } from "./event-loop-lag.js";
import { timeSessionOp } from "./session-timing.js";

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function busyLoop(ms: number): void {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    /* hold the thread */
  }
}

describe("startEventLoopLagMonitor", () => {
  let previousFlag: string | undefined;

  beforeEach(() => {
    previousFlag = process.env.MOKUN_SESSION_TIMING;
  });

  afterEach(() => {
    if (previousFlag === undefined) delete process.env.MOKUN_SESSION_TIMING;
    else process.env.MOKUN_SESSION_TIMING = previousFlag;
    vi.restoreAllMocks();
  });

  it("is a no-op when the diagnostic is off", async () => {
    delete process.env.MOKUN_SESSION_TIMING;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const stop = startEventLoopLagMonitor({ tickMs: 5 });
    await sleep(20);
    busyLoop(80);
    await sleep(20);
    stop();
    expect(log).not.toHaveBeenCalled();
  });

  it("names the synchronous section that blocked the loop", async () => {
    process.env.MOKUN_SESSION_TIMING = "1";
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const stop = startEventLoopLagMonitor({ tickMs: 10, blockThresholdMs: 50 });
    await sleep(30);
    timeSessionOp("test.busy", () => busyLoop(120));
    await sleep(40);
    stop();

    const lines = log.mock.calls.map((call) => String(call[0]));
    const block = lines.find((line) => line.includes("loop.block"));
    expect(block).toMatch(
      /^\[session-timing\] loop\.block (\d+)ms cause=test\.busy cause_ms=(\d+) cause_n=1 unattributed_ms=\d+$/
    );
    const [, lag, causeMs] = /loop\.block (\d+)ms .*cause_ms=(\d+)/.exec(block ?? "") ?? [];
    expect(Number(lag)).toBeGreaterThanOrEqual(90);
    expect(Number(causeMs)).toBeGreaterThanOrEqual(110);
  });

  it("reports cause=unknown for a block no section accounts for", async () => {
    process.env.MOKUN_SESSION_TIMING = "1";
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const stop = startEventLoopLagMonitor({ tickMs: 10, blockThresholdMs: 50 });
    await sleep(30);
    busyLoop(100);
    await sleep(40);
    stop();
    const lines = log.mock.calls.map((call) => String(call[0]));
    expect(
      lines.some((line) =>
        /loop\.block \d+ms cause=unknown cause_ms=0 cause_n=0 unattributed_ms=\d+$/.test(line)
      )
    ).toBe(true);
  });

  it("reports the lag that the named cause does not explain", async () => {
    process.env.MOKUN_SESSION_TIMING = "1";
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const stop = startEventLoopLagMonitor({ tickMs: 10, blockThresholdMs: 50 });
    await sleep(30);
    timeSessionOp("test.short", () => busyLoop(10));
    busyLoop(110);
    await sleep(40);
    stop();
    const block = log.mock.calls
      .map((call) => String(call[0]))
      .find((line) => line.includes("cause=test.short"));
    const [, unattributed] = /unattributed_ms=(\d+)$/.exec(block ?? "") ?? [];
    expect(Number(unattributed)).toBeGreaterThanOrEqual(60);
  });

  it("logs the delay distribution in the summary format", async () => {
    process.env.MOKUN_SESSION_TIMING = "1";
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const stop = startEventLoopLagMonitor({ summaryEveryMs: 60, resolutionMs: 5, tickMs: 5 });
    await sleep(30);
    busyLoop(30);
    await sleep(80);
    stop();
    const lines = log.mock.calls.map((call) => String(call[0]));
    expect(
      lines.some((line) => /^\[session-timing\] loop\.delay\.p99 \d+ms max=\d+ p50=\d+$/.test(line))
    ).toBe(true);
  });
});
