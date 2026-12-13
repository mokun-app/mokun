import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { isTerminalStatus, type AgentCatalogEntry, type SessionActivity } from "@mokun/runtime";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createNamedLease } from "../named-lease.js";
import { AgentRunLedger } from "./agent-run-ledger.js";
import { keepsRuntimeAlive, agentPauseKey } from "./agent-catalog.js";
import { pruneLedger } from "./agent-ledger-prune.js";
import { AgentScheduler, LOCK_STALE_MS, type ScheduledAgent } from "./agent-scheduler.js";
import { createSchedulerLock, schedulerLockPath } from "./agent-scheduler-lock.js";
import { orphanPatch, queuedRunVerdict } from "./agent-run-settle.js";
import { harness, project, saveAgent } from "./agent-runs-test-harness.js";
import { scheduledWorkspace } from "./agent-workspace-schedule.js";
import { scanTriggers } from "./agent-status.js";
import { agentRunHub } from "./agent-run-hub.js";
import { startAgentRun } from "./agent-run-launcher.js";
import type { AgentRunStart } from "./agent-run-launcher.js";

vi.mock("../ipc-session-deps.js", () => ({ openBackgroundSession: vi.fn() }));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const run = (id: string, extra: object = {}) => ({
  sessionId: id,
  agent: "a",
  projectRoot: "/r",
  trigger: "schedule" as const,
  startedAt: 100,
  status: "running" as const,
  ...extra
});
const idle = {
  generating: false,
  phase: "idle",
  pendingPermission: false,
  pendingUserInput: false
} as unknown as SessionActivity;

describe("Z13 terminal status", () => {
  it("is one reading", () => {
    expect(["running", "waiting"].map((s) => isTerminalStatus(s as never))).toEqual([false, false]);
    expect(
      ["completed", "failed", "cancelled", "skipped", "blocked"].every((s) =>
        isTerminalStatus(s as never)
      )
    ).toBe(true);
  });
});

describe("Z4 queued runs settle by their own queue item", () => {
  it("tells waiting, running and removed from the item's phase", () => {
    expect(queuedRunVerdict({ phase: "queued" })).toBe("waiting");
    expect(queuedRunVerdict({ phase: "running" })).toBe("running");
    expect(queuedRunVerdict({ phase: "gone" })).toBe("removed");
  });

  it("keeps two queued runs of one chat apart and cancels a released queue", async () => {
    const ledger = new AgentRunLedger(await makeTempDir("mokun-r5-"));
    ledger.start(run("a", { queuedItemId: "qa" }));
    ledger.start(run("b", { queuedItemId: "qb" }));
    // The chat generates the turn of item qa: b stays waiting, a follows the chat.
    const done = { ...idle, outcome: "completed" } as never;
    ledger.applyActivity("b", done, 200, undefined, "queued");
    expect(ledger.get("b")?.status).toBe("running");
    ledger.applyActivity("a", done, 200, undefined, "running");
    expect(ledger.get("a")?.status).toBe("completed");
    expect(ledger.get("a")?.queuedItemId).toBeUndefined();
    ledger.applyActivity("b", done, 300, undefined, "gone");
    expect(ledger.get("b")).toMatchObject({ status: "cancelled", error: "queue_removed" });
    ledger.start(run("gone", { queuedItemId: "q" }));
    ledger.settleReleasedQueue("gone");
    expect(ledger.get("gone")).toMatchObject({ status: "cancelled", error: "queue_removed" });
  });
});

describe("Z12 orphan policy", () => {
  it("lives outside the ledger and settles a dead owner", () => {
    const patch = orphanPatch(
      run("x", { pid: 9 }) as never,
      { isAlive: () => false, chatExists: () => true },
      5
    );
    expect(patch).toMatchObject({ status: "failed", error: "interrupted" });
  });
});

describe("Z1 a once trigger held back by a failed preflight", () => {
  it("still runs after the user fixes the definition (the file is then newer than the slot)", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-11-02T07:00:00Z") });
    const configDir = await makeTempDir("mokun-r5-once-");
    const ledger = new AgentRunLedger(configDir);
    const entry = {
      name: "once",
      prompt: "p",
      source: "project",
      triggers: [{ kind: "schedule", every: "once", at: "2026-11-02T06:00" }]
    } as unknown as AgentCatalogEntry;
    const sched: ScheduledAgent = { project: { projectId: "x", root: "/r" }, entry };
    let written = Date.parse("2026-11-01T00:00:00Z");
    let status: AgentRunStart = { status: "blocked", reason: "r", problems: [] };
    const startRun = vi.fn(async () => status);
    const scheduler = new AgentScheduler({
      agents: () => [sched],
      home: (a) => a.project,
      servedRoots: () => [sched].map((a) => a.project.root),
      ledger,
      paused: () => false,
      startRun,
      timeZone: () => "UTC",
      definitionModifiedAt: () => written,
      lock: createSchedulerLock(schedulerLockPath(configDir), {
        staleMs: LOCK_STALE_MS,
        pid: 1,
        isAlive: () => true
      })
    });
    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(startRun).toHaveBeenCalledTimes(1);
    // The user fixes the agent: the file is newer than the slot now.
    written = Date.parse("2026-11-02T06:30:00Z");
    status = { status: "started", sessionId: "s" };
    await scheduler.refresh();
    expect(startRun).toHaveBeenCalledTimes(2);
    expect(ledger.runsOf("/r", "once").some((r) => r.error === "missed")).toBe(false);
    scheduler.stop();
  });
});

describe("Z7 ownership is checked per slot", () => {
  it("stops handling slots once the lease went to another runtime", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-11-02T09:00:00Z") });
    const configDir = await makeTempDir("mokun-r5-own-");
    const ledger = new AgentRunLedger(configDir);
    const mk = (name: string): ScheduledAgent => ({
      project: { projectId: "x", root: "/r" },
      entry: {
        name,
        prompt: "p",
        source: "project",
        triggers: [{ kind: "schedule", every: "once", at: "2026-11-02T06:00" }]
      } as unknown as AgentCatalogEntry
    });
    let owned = true;
    const startRun = vi.fn(async (): Promise<AgentRunStart> => {
      owned = false;
      return { status: "started", sessionId: "s" };
    });
    const scheduler = new AgentScheduler({
      agents: () => [mk("a"), mk("b"), mk("c")],
      home: (a) => a.project,
      servedRoots: () => [mk("a"), mk("b"), mk("c")].map((a) => a.project.root),
      ledger,
      paused: () => false,
      startRun,
      timeZone: () => "UTC",
      lock: { tryAcquire: () => owned, release: () => undefined }
    });
    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(startRun).toHaveBeenCalledTimes(1);
    scheduler.stop();
  });
});

describe("Z9 the named lease keeps the runtime lease's identity rules", () => {
  it("replaces an owner whose pid was recycled, not one that proves itself", async () => {
    const file = path.join(await makeTempDir("mokun-r5-lease-"), "x.lock");
    let now = 1_000;
    const opts = { staleMs: 60_000, now: () => now, isAlive: () => true };
    const owner = createNamedLease(file, { ...opts, pid: 10, readStart: () => "Mon 08:00" });
    expect(owner.tryAcquire()).toBe(true);
    // Same pid, same start time, fresh heartbeat: the contender yields.
    expect(
      createNamedLease(file, { ...opts, pid: 11, readStart: () => "Mon 08:00" }).tryAcquire()
    ).toBe(false);
    // The pid now belongs to another process (other start time): the lease is free.
    const startOf = (pid: number) => (pid === 10 ? "Tue 09:00" : "Mon 07:00");
    expect(createNamedLease(file, { ...opts, pid: 11, readStart: startOf }).tryAcquire()).toBe(
      true
    );
    now += 120_000;
    expect(createNamedLease(file, { ...opts, pid: 12, readStart: startOf }).tryAcquire()).toBe(
      true
    );
  });
});

describe("Z2 one keep-alive predicate", () => {
  it("agrees between the status and the workspace schedule for paused and untrusted agents", async () => {
    const h = await harness();
    const daily = { triggers: [{ kind: "schedule" as const, every: "day" as const, at: "08:00" }] };
    const entry = saveAgent(h, "project", { name: "morning", ...daily });
    const now = new Date("2026-11-07T10:00:00Z");
    const ledger = new AgentRunLedger(h.configDir);
    ledger.setPaused(agentPauseKey(h.projectRoot, entry), true);
    const ctx = { ...h.ctx, workspaceRoot: h.projectRoot, isChatMode: false };
    expect(keepsRuntimeAlive(ctx, project(h), entry, now)).toBe(true);
    expect(scanTriggers(ctx, now, new Map(), ledger).keepAlive).toBe(true);
    expect(scheduledWorkspace(ctx, h.projectRoot, now, ledger)?.keepAlive).toBe(true);
  });
});

describe("Z5 prune keeps imported agents", () => {
  it("does not drop the bookkeeping of an agent passed as imported", async () => {
    const ledger = new AgentRunLedger(await makeTempDir("mokun-r5-prune-"));
    ledger.setSameChat("/r", "imp", "chat-1");
    ledger.setSameChat("/r", "gone", "chat-2");
    const mk = (name: string): ScheduledAgent => ({
      project: { projectId: "x", root: "/r" },
      entry: {
        name,
        prompt: "p",
        source: "claude-project",
        path: "/r/x.md"
      } as unknown as AgentCatalogEntry
    });
    pruneLedger(ledger, [mk("imp")], (a) => a.project, ["/r"]);
    expect(ledger.sameChatOf("/r", "imp")).toBe("chat-1");
    expect(ledger.sameChatOf("/r", "gone")).toBeUndefined();
  });
});

describe("Z3 a settled run keeps no grants or folders", () => {
  it("clears them after the run finishes", async () => {
    const h = await harness();
    const entry = saveAgent(h, "project", {
      grants: ["Read"],
      triggers: [{ kind: "schedule", every: "day", at: "08:00" }]
    });
    const { runReadFolders } = await import("./agent-run-read-folders.js");
    const started = await startAgentRun(h.ctx, {
      entry,
      project: project(h),
      kind: "manual",
      readFolders: [h.projectRoot]
    });
    expect(started.status).toBe("started");
    const id = (started as { sessionId: string }).sessionId;
    expect(runReadFolders(h.ctx, id)).toEqual([h.projectRoot]);
    h.scopes.get(id)!.store.setState((prev) => ({
      ...prev,
      generating: false,
      isLoading: false,
      lastRunOutcome: "completed"
    }));
    h.activityListeners.forEach((listener) => listener());
    expect(isTerminalStatus(agentRunHub(h.ctx).ledger.get(id)!.status)).toBe(true);
    expect(runReadFolders(h.ctx, id)).toEqual([]);
  });
});
