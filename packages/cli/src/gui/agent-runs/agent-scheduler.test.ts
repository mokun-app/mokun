import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import type { AgentCatalogEntry } from "@mokun/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AgentRunStart } from "./agent-run-launcher.js";
import { AgentRunLedger } from "./agent-run-ledger.js";
import {
  AgentScheduler,
  CHECK_INTERVAL_MS,
  LOCK_STALE_MS,
  MAX_TIMER_DELAY_MS,
  scheduleTriggerKey,
  type ScheduledAgent
} from "./agent-scheduler.js";
import { createSchedulerLock, schedulerLockPath } from "./agent-scheduler-lock.js";

const ROOT = "/projects/alpha";
const HOUR = 3_600_000;

function agent(name: string, at: string, every: "day" | "hour" = "day"): ScheduledAgent {
  const entry = {
    name,
    prompt: "Summarize",
    source: "project",
    triggers: [{ kind: "schedule", every, at }]
  } as unknown as AgentCatalogEntry;
  return { project: { projectId: "alpha", root: ROOT }, entry };
}

const pausedNames = new Set<string>();
let zone: string | undefined = "UTC";

async function setup(agents: ScheduledAgent[], pid = 100) {
  const configDir = await makeTempDir("mokun-scheduler-");
  const ledger = new AgentRunLedger(configDir);
  const startRun = vi.fn(async (): Promise<AgentRunStart> => ({
    status: "started",
    sessionId: "s1"
  }));
  const lockFile = schedulerLockPath(configDir);
  const make = (ownPid: number, run = startRun) =>
    new AgentScheduler({
      agents: () => agents,
      home: (a) => a.project,
      servedRoots: () => agents.map((a) => a.project.root),
      ledger,
      paused: (a) => pausedNames.has(a.entry.name),
      startRun: run,
      timeZone: () => zone,
      lock: createSchedulerLock(lockFile, {
        staleMs: LOCK_STALE_MS,
        pid: ownPid,
        isAlive: () => true
      })
    });
  return { configDir, ledger, startRun, make, scheduler: make(pid), agents };
}

describe("AgentScheduler", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-02T07:00:00Z"));
    pausedNames.clear();
    zone = "UTC";
  });
  afterEach(() => vi.useRealTimers());

  it("fires at the next occurrence and arms the one after", async () => {
    const { scheduler, startRun } = await setup([agent("morning", "08:00", "hour")]);
    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(startRun).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(HOUR);
    expect(startRun).toHaveBeenCalledTimes(1);
    expect(startRun).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "schedule", scheduledFor: "2026-11-02T08:00:00.000Z" })
    );

    await vi.advanceTimersByTimeAsync(HOUR);
    expect(startRun).toHaveBeenCalledTimes(2);
    expect(startRun).toHaveBeenLastCalledWith(
      expect.objectContaining({ scheduledFor: "2026-11-02T09:00:00.000Z" })
    );
    scheduler.stop();
  });

  it("re-arms when the catalog changes", async () => {
    const agents: ScheduledAgent[] = [];
    const { scheduler, startRun } = await setup(agents);
    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);

    agents.push(agent("late", "09:30"));
    await scheduler.refresh();
    await vi.advanceTimersByTimeAsync(2 * HOUR + 29 * 60_000);
    expect(startRun).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(startRun).toHaveBeenCalledTimes(1);
    scheduler.stop();
  });

  it("catches up once after a sleep and records the older slots as skipped", async () => {
    const { scheduler, startRun, ledger } = await setup([agent("daily", "08:00")]);
    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);

    // The Mac sleeps: the wall clock moves on, the timers' clock does not.
    vi.setSystemTime(new Date("2026-11-04T08:30:00Z"));
    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS);

    expect(startRun).toHaveBeenCalledTimes(1);
    expect(startRun).toHaveBeenCalledWith(
      expect.objectContaining({ scheduledFor: "2026-11-04T08:00:00.000Z" })
    );
    // The two older slots are one counted record.
    const skipped = ledger.runsOf(ROOT, "daily").filter((run) => run.status === "skipped");
    expect(skipped).toHaveLength(1);
    expect(skipped[0]).toMatchObject({ skipCount: 2, error: "missed" });

    // Handled: the next wake-up does not run it again.
    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS);
    expect(startRun).toHaveBeenCalledTimes(1);
    scheduler.stop();
  });

  it("records a due slot of a paused agent as skipped and does not replay it on resume", async () => {
    pausedNames.add("daily");
    const { scheduler, startRun, ledger } = await setup([agent("daily", "08:00")]);
    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);

    await vi.advanceTimersByTimeAsync(HOUR + 1_000);
    expect(startRun).not.toHaveBeenCalled();
    expect(ledger.runsOf(ROOT, "daily")).toMatchObject([
      { status: "skipped", error: "paused", scheduledFor: "2026-11-02T08:00:00.000Z" }
    ]);

    // Resumed: a reconcile finds the slot handled, only the next one runs.
    pausedNames.clear();
    await scheduler.refresh();
    expect(startRun).not.toHaveBeenCalled();
    vi.setSystemTime(new Date("2026-11-03T08:30:00Z"));
    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS);
    expect(startRun).toHaveBeenCalledTimes(1);
    expect(startRun).toHaveBeenCalledWith(
      expect.objectContaining({ scheduledFor: "2026-11-03T08:00:00.000Z" })
    );
    scheduler.stop();
  });

  it("runs only the most recent missed slot", async () => {
    const { scheduler, startRun, ledger } = await setup([agent("daily", "08:00")]);
    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);
    vi.setSystemTime(new Date("2026-11-03T19:00:00Z"));
    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS);
    // Tue 19:00: the most recent slot is Tue 08:00, nearer than Wed 08:00; Mon 08:00 is recorded as skipped.
    expect(startRun).toHaveBeenCalledWith(
      expect.objectContaining({ scheduledFor: "2026-11-03T08:00:00.000Z" })
    );
    expect(ledger.runsOf(ROOT, "daily").filter((r) => r.status === "skipped")).toHaveLength(1);
    scheduler.stop();
  });

  it("keeps a slot whose start found the agent busy and runs it when the agent frees", async () => {
    const { scheduler, startRun, ledger } = await setup([agent("busy", "08:00")]);
    startRun.mockResolvedValue({ status: "deferred", reason: "agent_busy", blockedBy: "s0" });
    scheduler.start();
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(startRun).toHaveBeenCalledTimes(1);
    expect(ledger.dueOccurrences()).toMatchObject([
      { target: "2026-11-02T08:00:00.000Z", attempts: 1, lastReason: "agent_busy" }
    ]);

    // The tick before the wait ran out does not try again; the run ending does.
    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS - 1_000);
    expect(startRun).toHaveBeenCalledTimes(1);
    startRun.mockResolvedValue({ status: "started", sessionId: "s2" });
    await scheduler.retryDue();
    expect(startRun).toHaveBeenCalledTimes(2);
    expect(startRun).toHaveBeenLastCalledWith(
      expect.objectContaining({ scheduledFor: "2026-11-02T08:00:00.000Z" })
    );
    expect(ledger.dueOccurrences()).toEqual([]);
    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS * 4);
    expect(startRun).toHaveBeenCalledTimes(2);
    scheduler.stop();
  });

  it("lets only one scheduler per config dir fire, and the other takes over when it stops", async () => {
    const { make, startRun } = await setup([agent("once", "08:00", "hour")]);
    const second = vi.fn(async (): Promise<AgentRunStart> => ({
      status: "started",
      sessionId: "s2"
    }));
    const first = make(100, startRun);
    const other = make(200, second);
    first.start();
    other.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(first.isOwner).toBe(true);
    expect(other.isOwner).toBe(false);

    await vi.advanceTimersByTimeAsync(HOUR);
    expect(startRun).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();

    first.stop();
    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS);
    expect(other.isOwner).toBe(true);
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(second).toHaveBeenCalledTimes(1);
    other.stop();
  });

  it("advances the trigger before the run starts, so a crash in between cannot fire it twice", async () => {
    const { scheduler, startRun, ledger } = await setup([agent("morning", "08:00", "hour")]);
    let cursorDuringStart: string | undefined;
    startRun.mockImplementation(async () => {
      cursorDuringStart = ledger.lastScheduledAt(
        ROOT,
        "morning",
        scheduleTriggerKey(agent("morning", "08:00", "hour").entry.triggers![0] as never)
      );
      throw new Error("crash");
    });
    scheduler.start();
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(cursorDuringStart).toBe("2026-11-02T08:00:00.000Z");
    expect(startRun).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS * 3);
    expect(startRun).toHaveBeenCalledTimes(1);
    expect(ledger.runsOf(ROOT, "morning")).toMatchObject([
      { status: "skipped", error: "start_failed" }
    ]);
    scheduler.stop();
  });

  it("does nothing once stopped, even for a reconcile that was already running", async () => {
    const { scheduler, startRun } = await setup([agent("morning", "08:00", "hour")]);
    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);
    scheduler.stop();
    await scheduler.refresh();
    await vi.advanceTimersByTimeAsync(3 * HOUR);
    expect(startRun).not.toHaveBeenCalled();
  });

  it("runs a once-trigger first seen after its time if it was written before it, else shows it missed", async () => {
    const once = (name: string) => {
      const a = agent(name, "08:00");
      (a.entry as { triggers: unknown[] }).triggers = [
        { kind: "schedule", every: "once", at: "2026-11-02T06:00" }
      ];
      return a;
    };
    const written = new Map([
      ["early", Date.parse("2026-11-01T12:00:00Z")],
      ["late", Date.parse("2026-11-02T06:30:00Z")]
    ]);
    const agents = [once("early"), once("late")];
    const { make, ledger, startRun } = await setup(agents);
    const scheduler = new AgentScheduler({
      agents: () => agents,
      home: (a) => a.project,
      servedRoots: () => agents.map((a) => a.project.root),
      ledger,
      paused: () => false,
      startRun,
      timeZone: () => "UTC",
      definitionModifiedAt: (a) => written.get(a.entry.name),
      lock: createSchedulerLock(schedulerLockPath(await makeTempDir("mokun-once-")), {
        staleMs: LOCK_STALE_MS,
        pid: 1,
        isAlive: () => true
      })
    });
    void make;
    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(startRun).toHaveBeenCalledTimes(1);
    expect(startRun).toHaveBeenCalledWith(
      expect.objectContaining({ scheduledFor: "2026-11-02T06:00:00.000Z" })
    );
    expect(ledger.runsOf(ROOT, "late")).toMatchObject([{ status: "skipped", error: "missed" }]);
    scheduler.stop();
  });

  it("keeps the timer delay within what setTimeout accepts", () => {
    expect(MAX_TIMER_DELAY_MS).toBe(2_147_483_647);
  });
});

describe("scheduler lock", () => {
  it("replaces an owner whose process is gone or whose heartbeat is stale", async () => {
    const dir = await makeTempDir("mokun-scheduler-lock-");
    const file = path.join(dir, "scheduler.lock");
    let now = 1_000;
    let alive = true;
    const options = { staleMs: 90_000, now: () => now, isAlive: () => alive };
    const a = createSchedulerLock(file, { ...options, pid: 1 });
    const b = createSchedulerLock(file, { ...options, pid: 2 });
    expect(a.tryAcquire()).toBe(true);
    expect(b.tryAcquire()).toBe(false);
    alive = false;
    expect(b.tryAcquire()).toBe(true);
    alive = true;
    expect(a.tryAcquire()).toBe(false);
    now += 100_000;
    expect(a.tryAcquire()).toBe(true);
  });

  it("lets exactly one of several contenders take over a stale lease", async () => {
    const dir = await makeTempDir("mokun-scheduler-lock-");
    const file = path.join(dir, "scheduler.lock");
    let now = 1_000;
    const options = { staleMs: 90_000, now: () => now, isAlive: () => true };
    const old = createSchedulerLock(file, { ...options, pid: 1 });
    expect(old.tryAcquire()).toBe(true);
    now += 100_000;
    const contenders = [2, 3, 4].map((pid) => createSchedulerLock(file, { ...options, pid }));
    const winners = contenders.map((c) => c.tryAcquire());
    expect(winners.filter(Boolean)).toHaveLength(1);
    // The winner keeps it; nobody else gets in while its heartbeat is fresh.
    const winner = contenders[winners.indexOf(true)]!;
    expect(winner.tryAcquire()).toBe(true);
    expect(contenders.filter((c) => c !== winner).some((c) => c.tryAcquire())).toBe(false);
  });

  it("creates the lease exclusively: a second fresh claim loses", async () => {
    const dir = await makeTempDir("mokun-scheduler-lock-");
    const file = path.join(dir, "scheduler.lock");
    const options = { staleMs: 90_000, isAlive: () => true };
    expect(createSchedulerLock(file, { ...options, pid: 1 }).tryAcquire()).toBe(true);
    expect(createSchedulerLock(file, { ...options, pid: 2 }).tryAcquire()).toBe(false);
  });
});
