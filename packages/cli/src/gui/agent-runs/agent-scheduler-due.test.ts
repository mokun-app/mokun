import { makeTempDir } from "@mokun/core/test-support";
import type { AgentCatalogEntry } from "@mokun/runtime";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

import type { AgentRunStart } from "./agent-run-launcher.js";
import { AgentRunLedger } from "./agent-run-ledger.js";
import {
  AgentScheduler,
  CHECK_INTERVAL_MS,
  LOCK_STALE_MS,
  type ScheduledAgent
} from "./agent-scheduler.js";
import { createSchedulerLock, schedulerLockPath } from "./agent-scheduler-lock.js";

const ROOT = "/projects/alpha";
const HOUR = 3_600_000;

type Trigger = Record<string, unknown>;

function agent(name: string, trigger: Trigger = { every: "day", at: "08:00" }): ScheduledAgent {
  const entry = {
    name,
    prompt: "Summarize",
    source: "project",
    triggers: [{ kind: "schedule", ...trigger }]
  } as unknown as AgentCatalogEntry;
  return { project: { projectId: "alpha", root: ROOT }, entry };
}

const modelDown: AgentRunStart = {
  status: "blocked",
  reason: "model_unreachable:lan",
  problems: [{ code: "model_unreachable", subject: "lan" }]
};
const needsTrust: AgentRunStart = {
  status: "blocked",
  reason: "needs_trust:daily",
  problems: [{ code: "needs_trust", subject: "daily" }]
};
const started: AgentRunStart = { status: "started", sessionId: "s1" };

let zone: string | undefined;

/** A runtime: a scheduler over the ledger of `configDir`, with its own lease file unless `lockDir` is shared. */
function runtime(
  configDir: string,
  agents: ScheduledAgent[],
  startRun: Mock<() => Promise<AgentRunStart>>,
  options: { lockDir?: string; pid?: number } = {}
) {
  const ledger = new AgentRunLedger(configDir);
  const scheduler = new AgentScheduler({
    agents: () => agents,
    home: (a) => a.project,
    servedRoots: () => agents.map((a) => a.project.root),
    ledger,
    paused: () => false,
    startRun,
    timeZone: () => zone,
    lock: createSchedulerLock(schedulerLockPath(options.lockDir ?? configDir), {
      staleMs: LOCK_STALE_MS,
      pid: options.pid ?? 1,
      isAlive: () => true
    })
  });
  return { ledger, scheduler };
}

describe("due slots", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-02T07:00:00Z"));
    zone = "UTC";
  });
  afterEach(() => vi.useRealTimers());

  it("retries a start the network blocked and runs the slot once it passes", async () => {
    const dir = await makeTempDir("mokun-due-");
    const startRun = vi.fn(async (): Promise<AgentRunStart> => modelDown);
    const { scheduler, ledger } = runtime(dir, [agent("daily")], startRun);
    scheduler.start();
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(startRun).toHaveBeenCalledTimes(1);
    expect(ledger.dueOccurrences()).toMatchObject([
      { attempts: 1, lastReason: "model_unreachable:lan" }
    ]);

    // Wi-Fi is up again: the next tick after the wait runs it, once.
    startRun.mockResolvedValue(started);
    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS * 2);
    expect(startRun).toHaveBeenCalledTimes(2);
    expect(startRun).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: "schedule", scheduledFor: "2026-11-02T08:00:00.000Z" })
    );
    expect(ledger.dueOccurrences()).toEqual([]);
    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS * 10);
    expect(startRun).toHaveBeenCalledTimes(2);
    scheduler.stop();
  });

  it("leaves the due slots of a project another runtime serves alone", async () => {
    const dir = await makeTempDir("mokun-due-");
    const otherLock = await makeTempDir("mokun-due-lock-");
    const startRun = vi.fn(async (): Promise<AgentRunStart> => modelDown);
    const own = runtime(dir, [agent("daily")], startRun);
    own.scheduler.start();
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(own.ledger.dueOccurrences()).toHaveLength(1);
    own.scheduler.stop();

    // A second runtime shares the ledger, serves another project and knows no agent of this one.
    const other = runtime(
      dir,
      [],
      vi.fn(async (): Promise<AgentRunStart> => started),
      {
        lockDir: otherLock,
        pid: 2
      }
    );
    other.scheduler.start();
    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS * 3);
    expect(other.ledger.dueOccurrences()).toMatchObject([{ agent: "daily", projectRoot: ROOT }]);
    other.scheduler.stop();
  });

  it("backs off between attempts instead of probing every tick", async () => {
    const dir = await makeTempDir("mokun-due-");
    const startRun = vi.fn(async (): Promise<AgentRunStart> => modelDown);
    const { scheduler } = runtime(dir, [agent("daily")], startRun);
    scheduler.start();
    await vi.advanceTimersByTimeAsync(HOUR + 10 * 60_000);
    // 08:00 first, +30 s, +60 s, +120 s, +240 s ... within ten minutes: five, not twenty.
    expect(startRun.mock.calls.length).toBeGreaterThanOrEqual(4);
    expect(startRun.mock.calls.length).toBeLessThanOrEqual(6);
    scheduler.stop();
  });

  it("records the slot every time it expires on a transient cause, never silently", async () => {
    const dir = await makeTempDir("mokun-due-");
    const startRun = vi.fn(async (): Promise<AgentRunStart> => modelDown);
    const { scheduler, ledger } = runtime(dir, [agent("daily")], startRun);
    scheduler.start();
    // Day one: the slot is nearer to 08:00 than to the next 08:00 until 20:00.
    await vi.advanceTimersByTimeAsync(HOUR + 11 * HOUR);
    expect(ledger.dueOccurrences()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(HOUR + CHECK_INTERVAL_MS);
    expect(ledger.dueOccurrences()).toEqual([]);
    const first = ledger.runsOf(ROOT, "daily").filter((r) => r.status === "skipped");
    expect(first).toMatchObject([
      { error: "missed:model_unreachable:lan", scheduledFor: "2026-11-02T08:00:00.000Z" }
    ]);

    // Day two ends the same way: the same cause is a second, counted occurrence.
    await vi.advanceTimersByTimeAsync(12 * HOUR);
    expect(ledger.dueOccurrences()).toMatchObject([{ target: "2026-11-03T08:00:00.000Z" }]);
    await vi.advanceTimersByTimeAsync(13 * HOUR);
    const skipped = ledger.runsOf(ROOT, "daily").filter((r) => r.status === "skipped");
    expect(skipped).toMatchObject([{ error: "missed:model_unreachable:lan", skipCount: 2 }]);
    scheduler.stop();
  });

  it("drops a slot a configuration problem blocks, and does not retry it", async () => {
    const dir = await makeTempDir("mokun-due-");
    const startRun = vi.fn(async (): Promise<AgentRunStart> => needsTrust);
    const { scheduler, ledger } = runtime(dir, [agent("daily")], startRun);
    scheduler.start();
    await vi.advanceTimersByTimeAsync(HOUR + 20 * CHECK_INTERVAL_MS);
    expect(startRun).toHaveBeenCalledTimes(1);
    expect(ledger.dueOccurrences()).toEqual([]);
    scheduler.stop();
  });

  it("keeps a once slot that found the agent busy until it runs", async () => {
    const dir = await makeTempDir("mokun-due-");
    const startRun = vi.fn(
      async (): Promise<AgentRunStart> => ({
        status: "deferred",
        reason: "agent_busy",
        blockedBy: "s0"
      })
    );
    const once = agent("once", { every: "once", at: "2026-11-02T08:00" });
    const { scheduler, ledger } = runtime(dir, [once], startRun);
    scheduler.start();
    await vi.advanceTimersByTimeAsync(HOUR);
    // Days pass with the agent busy: a once slot has no later run to be nearer to.
    await vi.advanceTimersByTimeAsync(48 * HOUR);
    expect(ledger.dueOccurrences()).toHaveLength(1);
    expect(ledger.runsOf(ROOT, "once")).toEqual([]);

    startRun.mockResolvedValue(started);
    await scheduler.retryDue();
    expect(startRun).toHaveBeenLastCalledWith(
      expect.objectContaining({ scheduledFor: "2026-11-02T08:00:00.000Z" })
    );
    expect(ledger.dueOccurrences()).toEqual([]);
    scheduler.stop();
  });

  it("keeps a once slot a configuration problem blocks, for the day the user fixes it", async () => {
    const dir = await makeTempDir("mokun-due-");
    const startRun = vi.fn(async (): Promise<AgentRunStart> => needsTrust);
    const once = agent("once", { every: "once", at: "2026-11-02T08:00" });
    const { scheduler, ledger } = runtime(dir, [once], startRun);
    scheduler.start();
    await vi.advanceTimersByTimeAsync(HOUR + HOUR);
    expect(ledger.dueOccurrences()).toHaveLength(1);
    startRun.mockResolvedValue(started);
    await scheduler.retryDue();
    expect(ledger.dueOccurrences()).toEqual([]);
    scheduler.stop();
  });

  it("survives a restart: a new scheduler on the same ledger carries on with the waiting slot", async () => {
    const dir = await makeTempDir("mokun-due-");
    const down = vi.fn(async (): Promise<AgentRunStart> => modelDown);
    const first = runtime(dir, [agent("daily")], down);
    first.scheduler.start();
    await vi.advanceTimersByTimeAsync(HOUR);
    first.scheduler.stop();
    first.ledger.close();
    expect(down).toHaveBeenCalledTimes(1);

    const up = vi.fn(async (): Promise<AgentRunStart> => started);
    const second = runtime(dir, [agent("daily")], up);
    second.scheduler.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(up).toHaveBeenCalledTimes(1);
    expect(up).toHaveBeenCalledWith(
      expect.objectContaining({ scheduledFor: "2026-11-02T08:00:00.000Z" })
    );
    expect(second.ledger.dueOccurrences()).toEqual([]);
    second.scheduler.stop();
  });

  it("starts a slot once when two runtimes share the ledger, even without a shared lease", async () => {
    const dir = await makeTempDir("mokun-due-");
    const lockA = await makeTempDir("mokun-due-lock-");
    const lockB = await makeTempDir("mokun-due-lock-");
    const startA = vi.fn(async (): Promise<AgentRunStart> => started);
    const startB = vi.fn(async (): Promise<AgentRunStart> => started);
    const a = runtime(dir, [agent("daily")], startA, { lockDir: lockA, pid: 1 });
    const b = runtime(dir, [agent("daily")], startB, { lockDir: lockB, pid: 2 });
    a.scheduler.start();
    b.scheduler.start();
    await vi.advanceTimersByTimeAsync(HOUR + CHECK_INTERVAL_MS * 2);
    expect(startA.mock.calls.length + startB.mock.calls.length).toBe(1);
    a.scheduler.stop();
    b.scheduler.stop();
  });

  it("moves the next occurrence when the host time zone changes", async () => {
    const dir = await makeTempDir("mokun-due-");
    const startRun = vi.fn(async (): Promise<AgentRunStart> => started);
    const { scheduler } = runtime(dir, [agent("daily")], startRun);
    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);

    // The user lands in Tokyo (UTC+9): 08:00 there is 23:00 UTC, not 08:00 UTC.
    zone = "Asia/Tokyo";
    await scheduler.refresh();
    await vi.advanceTimersByTimeAsync(2 * HOUR);
    expect(startRun).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(14 * HOUR + 1_000);
    expect(startRun).toHaveBeenCalledTimes(1);
    expect(startRun).toHaveBeenCalledWith(
      expect.objectContaining({ scheduledFor: "2026-11-02T23:00:00.000Z" })
    );
    scheduler.stop();
  });

  it("does not throw on a zone nobody knows and falls back to the process zone", async () => {
    const dir = await makeTempDir("mokun-due-");
    const startRun = vi.fn(async (): Promise<AgentRunStart> => started);
    zone = "Mars/Olympus";
    const { scheduler } = runtime(dir, [agent("daily", { every: "hour", at: "00:00" })], startRun);
    scheduler.start();
    await vi.advanceTimersByTimeAsync(2 * HOUR);
    expect(startRun).toHaveBeenCalled();
    scheduler.stop();
  });
});
