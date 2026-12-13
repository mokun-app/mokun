import { makeTempDir } from "@mokun/core/test-support";
import { NOTHING_NEW_TOKEN, type AgentsHost, type AgentTrigger } from "@mokun/runtime";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { openBackgroundSession } from "../ipc-session-deps.js";
import { saveSessionScope } from "../session-persist.js";
import { agentPauseKey } from "./agent-catalog.js";
import { createAgentsHost } from "./agent-ipc-host.js";
import { advanceScheduleCursors, applyAgentsPauseChange } from "./agent-pause.js";
import { agentRunHub } from "./agent-run-hub.js";
import { startAgentRun } from "./agent-run-launcher.js";
import { scheduleTriggerKey } from "./agent-scheduler.js";
import { harness, project, saveAgent, type Harness } from "./agent-runs-test-harness.js";

vi.mock("@mokun/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@mokun/runtime")>()),
  setSessionOrigin: vi.fn(() => true),
  renameSession: vi.fn(() => true),
  checkModelReachable: vi.fn(async () => ({ ok: true }))
}));
vi.mock("../ipc-session-deps.js", () => ({ openBackgroundSession: vi.fn() }));
vi.mock("../session-persist.js", () => ({ saveSessionScope: vi.fn() }));

const updater = vi.hoisted(() => ({
  apply: vi.fn(async (_next: Record<string, unknown>) => {})
}));
vi.mock("../settings-apply.js", () => ({
  createSettingsUpdater: () => ({ applySettingsUpdate: updater.apply })
}));

const DAILY: AgentTrigger[] = [{ kind: "schedule", every: "day", at: "08:00" }];

beforeEach(() => {
  vi.mocked(openBackgroundSession).mockReset();
  vi.mocked(saveSessionScope).mockReset();
});

/** The run chat ends on `answer`; the activity listeners tell the hub. */
function finishRun(h: Harness, sessionId: string, answer: string, outcome = "completed"): void {
  h.scopes.get(sessionId)!.store.setState((prev) => ({
    ...prev,
    messages: [...prev.messages, { id: "a1", order: 9, role: "assistant", text: answer } as never],
    generating: false,
    isLoading: false,
    lastRunOutcome: outcome as never
  }));
  h.activityListeners.forEach((listener) => listener());
}

async function startScheduled(h: Harness, extra: object = {}) {
  const entry = saveAgent(h, "project", { triggers: DAILY, ...extra });
  await startAgentRun(h.ctx, { entry, project: project(h), kind: "schedule" });
  return entry;
}

describe("agent inbox", () => {
  let h: Harness;
  let host: AgentsHost;
  beforeEach(async () => {
    h = await harness();
    host = createAgentsHost(h.ctx);
  });

  it("counts a finished unattended run as unread until its chat is opened", async () => {
    await startScheduled(h);
    const hub = agentRunHub(h.ctx);
    expect(hub.status().unreadCount).toBe(0);

    finishRun(h, "run-1", "Three tickets are overdue.");
    expect(hub.ledger.get("run-1")).toMatchObject({
      status: "completed",
      endedAt: expect.any(Number)
    });
    expect(hub.ledger.get("run-1")?.quiet).toBeUndefined();
    expect(hub.status().unreadCount).toBe(1);
    const unread = await host.listAgentInbox({ filter: "unread" });
    expect(unread.runs).toEqual([
      expect.objectContaining({
        sessionId: "run-1",
        agent: "morning",
        title: "Morning overview",
        projectId: "proj-a",
        trigger: "schedule",
        status: "completed",
        unread: true,
        problem: false,
        notifyMode: "when_result"
      })
    ]);

    hub.ledger.noteOpened("run-1", Date.now());
    expect(hub.status().unreadCount).toBe(0);
    expect((await host.listAgentInbox({ filter: "unread" })).runs).toEqual([]);
    expect((await host.listAgentInbox({ filter: "all" })).runs).toHaveLength(1);
  });

  it("marks a run that ends on the nothing-new token quiet: listed under All, never unread", async () => {
    await startScheduled(h);
    finishRun(h, "run-1", `  ${NOTHING_NEW_TOKEN}\n`);
    const hub = agentRunHub(h.ctx);
    expect(hub.ledger.get("run-1")?.quiet).toBe(true);
    expect(hub.status().unreadCount).toBe(0);
    expect((await host.listAgentInbox({ filter: "unread" })).runs).toEqual([]);
    expect((await host.listAgentInbox({ filter: "all" })).runs).toEqual([
      expect.objectContaining({ sessionId: "run-1", quiet: true, unread: false })
    ]);
    const wire = await host.listAgentRuns({ name: "morning" });
    expect(wire.runs?.[0]).toMatchObject({ quiet: true, notifyMode: "when_result" });
  });

  it("does not take a token inside prose for a quiet run", async () => {
    await startScheduled(h);
    finishRun(h, "run-1", `Nothing: ${NOTHING_NEW_TOKEN}`);
    expect(agentRunHub(h.ctx).ledger.get("run-1")?.quiet).toBeUndefined();
  });

  it("lists failed runs and skipped occurrences under Problems, not the ones skipped by a pause", async () => {
    await startScheduled(h);
    finishRun(h, "run-1", "", "failed");
    const { ledger } = agentRunHub(h.ctx);
    const base = { projectRoot: h.projectRoot, agent: "morning", trigger: "schedule" as const };
    ledger.recordSkipped({ ...base, reason: "missed", scheduledFor: "2026-11-02T08:00:00.000Z" });
    ledger.recordSkipped({ ...base, reason: "paused", scheduledFor: "2026-11-03T08:00:00.000Z" });

    const problems = (await host.listAgentInbox({ filter: "problems" })).runs!;
    expect(problems.map((r) => [r.status, r.reason])).toEqual(
      expect.arrayContaining([
        ["failed", undefined],
        ["skipped", "missed"]
      ])
    );
    expect(problems).toHaveLength(2);
    expect(problems.every((r) => r.problem)).toBe(true);
    expect((await host.listAgentInbox({ filter: "all" })).runs).toHaveLength(3);
  });

  it("limits to a project's agents plus the app-wide ones, newest first, bounded by limit", async () => {
    const entry = saveAgent(h, "project", { triggers: DAILY });
    const { ledger } = agentRunHub(h.ctx);
    const other = await makeTempDir("mokun-other-root-");
    const row = (sessionId: string, projectRoot: string, startedAt: number) => ({
      sessionId,
      agent: entry.name,
      projectRoot,
      startedAt,
      trigger: "schedule" as const,
      status: "completed" as const
    });
    ledger.start(row("old", h.projectRoot, 10));
    ledger.start(row("new", h.projectRoot, 30));
    ledger.start(row("foreign", other, 20));

    const scoped = await host.listAgentInbox({ projectId: "proj-a", filter: "all" });
    expect(scoped.runs?.map((r) => r.sessionId)).toEqual(["new", "old"]);
    const everything = await host.listAgentInbox({ filter: "all", limit: 2 });
    expect(everything.runs?.map((r) => r.sessionId)).toEqual(["new", "foreign"]);
  });
});

describe("agents status list", () => {
  it("lists every agent, soonest next run first, with the pause and without next run when paused", async () => {
    const h = await harness();
    const hub = agentRunHub(h.ctx);
    saveAgent(h, "project", { name: "plain", title: "Plain" });
    saveAgent(h, "project", { name: "daily", title: "Daily", triggers: DAILY });
    const napping = saveAgent(h, "project", { name: "napping", title: "Napping", triggers: DAILY });
    hub.ledger.setPaused(agentPauseKey(h.projectRoot, napping), true);
    hub.invalidateCatalog();

    const { agents, nextRuns } = hub.status();
    expect(agents.map((a) => [a.name, a.paused, a.nextRunAt !== undefined])).toEqual([
      ["daily", false, true],
      ["napping", true, false],
      ["plain", false, false]
    ]);
    expect(agents.every((a) => a.projectId === "proj-a")).toBe(true);
    expect(nextRuns.map((r) => r.agent)).toEqual(["daily"]);
  });
});

describe("agent pause", () => {
  it("writes the agent's own switch and lists it", async () => {
    const h = await harness();
    const host = createAgentsHost(h.ctx);
    saveAgent(h, "project", { triggers: DAILY });
    await host.setAgentPaused({ name: "morning", scope: "project", paused: true });
    expect((await host.listAgents({})).agents?.[0]).toMatchObject({
      name: "morning",
      paused: true
    });
    await host.setAgentPaused({ name: "morning", scope: "project", paused: false });
    expect((await host.listAgents({})).agents?.[0]).toMatchObject({ paused: false });
    expect(() => host.setAgentPaused({ name: "morning", scope: "user", paused: true })).toThrow(
      /lives in "project"/
    );
  });

  it("sends the global pause through the settings update", async () => {
    const h = await harness();
    const host = createAgentsHost(h.ctx);
    updater.apply.mockImplementationOnce(async (next) => {
      h.ctx.settings = next as never;
    });
    await expect(host.setAgentsPaused({ paused: true })).resolves.toEqual({
      success: true,
      paused: true
    });
    expect(updater.apply).toHaveBeenCalledWith(expect.objectContaining({ agentsPaused: true }));
  });

  it("moves the schedule cursors to now on resume, so missed slots are not replayed", async () => {
    const h = await harness();
    const entry = saveAgent(h, "project", { triggers: DAILY });
    const { ledger } = agentRunHub(h.ctx);
    const key = scheduleTriggerKey(entry.triggers![0] as never);
    ledger.setLastScheduledAt(h.projectRoot, "morning", key, "2026-11-01T08:00:00.000Z");

    const now = new Date("2026-11-07T10:00:00.000Z");
    advanceScheduleCursors(h.ctx, { name: "other", root: h.projectRoot }, now);
    expect(ledger.lastScheduledAt(h.projectRoot, "morning", key)).toBe("2026-11-01T08:00:00.000Z");
    advanceScheduleCursors(h.ctx, { name: "morning", root: h.projectRoot }, now);
    expect(ledger.lastScheduledAt(h.projectRoot, "morning", key)).toBe(now.toISOString());
  });

  it("publishes the global pause in the status and advances the cursors only on resume", async () => {
    const h = await harness();
    const entry = saveAgent(h, "project", { triggers: DAILY });
    const hub = agentRunHub(h.ctx);
    const key = scheduleTriggerKey(entry.triggers![0] as never);
    hub.ledger.setLastScheduledAt(h.projectRoot, "morning", key, "2026-11-01T08:00:00.000Z");
    expect(hub.status().paused).toBe(false);

    h.ctx.settings = { ...h.ctx.settings, agentsPaused: true };
    applyAgentsPauseChange(h.ctx, false, true);
    expect(hub.status().paused).toBe(true);
    expect(hub.ledger.lastScheduledAt(h.projectRoot, "morning", key)).toBe(
      "2026-11-01T08:00:00.000Z"
    );

    h.ctx.settings = { ...h.ctx.settings, agentsPaused: false };
    applyAgentsPauseChange(h.ctx, true, false);
    expect(hub.status().paused).toBe(false);
    expect(hub.ledger.lastScheduledAt(h.projectRoot, "morning", key)).not.toBe(
      "2026-11-01T08:00:00.000Z"
    );
  });
});
