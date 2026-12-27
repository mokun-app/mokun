/** A slot that expired because its start stayed blocked is a blocked run: told once per reason. */
import { makeTempDir } from "@mokun/core/test-support";
import type { AgentCatalogEntry, AgentRunStart } from "@mokun/runtime";
import {
  AgentRunLedger,
  AgentScheduler,
  CHECK_INTERVAL_MS,
  createSchedulerLock,
  isUnreadRun,
  LOCK_STALE_MS,
  schedulerLockPath,
  type ScheduledAgent
} from "@mokun/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ROOT = "/projects/alpha";
const HOUR = 3_600_000;

const modelDown: AgentRunStart = {
  status: "blocked",
  reason: "model_unreachable:lan",
  problems: [{ code: "model_unreachable", subject: "lan" }]
};

function agent(notify?: { mode: "never" }): ScheduledAgent {
  const entry = {
    name: "daily",
    prompt: "Summarize",
    source: "project",
    triggers: [{ kind: "schedule", every: "day", at: "08:00" }],
    ...(notify ? { notify } : {})
  } as unknown as AgentCatalogEntry;
  return { project: { projectId: "alpha", root: ROOT }, entry };
}

async function runtime(scheduled: ScheduledAgent, answer: AgentRunStart = modelDown) {
  const dir = await makeTempDir("mokun-expired-");
  const ledger = new AgentRunLedger(dir);
  const scheduler = new AgentScheduler({
    agents: () => [scheduled],
    home: (a) => a.project,
    servedRoots: () => [ROOT],
    ledger,
    paused: () => false,
    startRun: async () => answer,
    timeZone: () => "UTC",
    lock: createSchedulerLock(schedulerLockPath(dir), {
      staleMs: LOCK_STALE_MS,
      pid: 1,
      isAlive: () => true
    })
  });
  return { ledger, scheduler };
}

const records = (ledger: AgentRunLedger) => ledger.runsOf(ROOT, "daily");

describe("an expired blocked slot", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-02T07:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("is one blocked record that notifies, then counted skips while the reason stays", async () => {
    const { scheduler, ledger } = await runtime(agent());
    scheduler.start();
    await vi.advanceTimersByTimeAsync(HOUR + 12 * HOUR + CHECK_INTERVAL_MS);
    expect(records(ledger)).toMatchObject([
      {
        status: "blocked",
        error: "model_unreachable:lan",
        problems: [{ code: "model_unreachable", subject: "lan" }],
        scheduledFor: "2026-11-02T08:00:00.000Z"
      }
    ]);
    expect(isUnreadRun(records(ledger)[0]!)).toBe(true);

    await vi.advanceTimersByTimeAsync(24 * HOUR);
    expect(records(ledger).filter((r) => r.status === "blocked")).toHaveLength(1);
    expect(records(ledger).filter((r) => r.status === "skipped")).toMatchObject([
      { error: "missed:model_unreachable:lan" }
    ]);
    scheduler.stop();
  });

  it("stays silent for an agent that never notifies", async () => {
    const { scheduler, ledger } = await runtime(agent({ mode: "never" }));
    scheduler.start();
    await vi.advanceTimersByTimeAsync(HOUR + 12 * HOUR + CHECK_INTERVAL_MS);
    expect(records(ledger)).toMatchObject([{ status: "blocked", notifyMode: "never" }]);
    expect(records(ledger).some(isUnreadRun)).toBe(false);
    scheduler.stop();
  });

  it("is only missed when the app was away as it expired", async () => {
    const { scheduler, ledger } = await runtime(agent());
    scheduler.start();
    await vi.advanceTimersByTimeAsync(HOUR + CHECK_INTERVAL_MS);
    scheduler.stop();
    vi.setSystemTime(new Date("2026-11-02T21:00:00Z"));
    scheduler.start();
    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS);
    expect(records(ledger)).toMatchObject([
      { status: "skipped", error: "missed:model_unreachable:lan" }
    ]);
    scheduler.stop();
  });

  it("is only missed when the slot waited for a busy agent", async () => {
    const { scheduler, ledger } = await runtime(agent(), {
      status: "deferred",
      reason: "agent_busy",
      blockedBy: "s0"
    });
    scheduler.start();
    await vi.advanceTimersByTimeAsync(HOUR + 12 * HOUR + CHECK_INTERVAL_MS);
    expect(records(ledger)).toMatchObject([{ status: "skipped", error: "missed:agent_busy" }]);
    scheduler.stop();
  });
});
