import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import type { AgentCatalogEntry } from "@mokun/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { openBackgroundSession } from "../ipc-session-deps.js";
import { saveSessionScope } from "../session-persist.js";
import { agentPauseKey } from "./agent-catalog.js";
import { folderAgentRule } from "./agent-dry-run.js";
import { folderPathProblem } from "./agent-folder-scan.js";
import { pruneLedger } from "./agent-ledger-prune.js";
import { createAgentsHost } from "./agent-ipc-host.js";
import { agentRunHub } from "./agent-run-hub.js";
import { startAgentRun, type AgentRunStart } from "./agent-run-launcher.js";
import { AgentRunLedger } from "./agent-run-ledger.js";
import { applyRunRetention } from "./agent-run-retention.js";
import { AgentScheduler, LOCK_STALE_MS, type ScheduledAgent } from "./agent-scheduler.js";
import { createSchedulerLock, schedulerLockPath } from "./agent-scheduler-lock.js";
import { harness, project, saveAgent } from "./agent-runs-test-harness.js";

vi.mock("@mokun/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@mokun/runtime")>()),
  setSessionOrigin: vi.fn(() => true),
  renameSession: vi.fn(() => true),
  checkModelReachable: vi.fn(async () => ({ ok: true }))
}));
vi.mock("../ipc-session-deps.js", () => ({ openBackgroundSession: vi.fn() }));
vi.mock("../session-persist.js", () => ({ saveSessionScope: vi.fn() }));
vi.mock("../workbench-wiring.js", () => ({ workbenchHub: () => ({ notify: vi.fn() }) }));

beforeEach(() => {
  vi.mocked(openBackgroundSession).mockReset();
  vi.mocked(saveSessionScope).mockReset();
});

const daily = [{ kind: "schedule" as const, every: "day" as const, at: "08:00" }];

describe("saveAgent consent (X3)", () => {
  it("trusts only what the user's input says, not what the file kept besides", async () => {
    const h = await harness();
    const host = createAgentsHost(h.ctx);
    // A cloned file with a grant the editor input does not mention.
    saveAgent(h, "project", { grants: ["Bash(rm:*)"], triggers: daily }, false);
    const partial = await host.saveAgent({
      scope: "project",
      definition: { name: "morning", description: "Summarize the tickets", triggers: daily }
    });
    expect(partial.trust).toBe("untrusted");

    const full = await host.saveAgent({
      scope: "project",
      definition: {
        name: "morning",
        description: "Summarize the tickets",
        prompt: "List open tickets by priority.",
        grants: ["Bash(rm:*)"],
        triggers: daily
      }
    });
    expect(full.trust).toBe("trusted");
  });
});

describe("pause is user-side state (X4)", () => {
  it("ignores a project file's paused key and keeps the user's choice out of the file", async () => {
    const h = await harness();
    const host = createAgentsHost(h.ctx);
    const entry = saveAgent(h, "project", { triggers: daily, paused: true });
    expect((await host.listAgents({})).agents?.[0]).toMatchObject({ paused: false });

    await host.setAgentPaused({ name: "morning", scope: "project", paused: true });
    expect((await host.listAgents({})).agents?.[0]).toMatchObject({ paused: true });
    expect(agentRunHub(h.ctx).ledger.pausedOf(agentPauseKey(h.projectRoot, entry))).toBe(true);
    await host.setAgentPaused({ name: "morning", scope: "project", paused: false });
    expect((await host.listAgents({})).agents?.[0]).toMatchObject({ paused: false });
  });

  it("reads a user agent's paused key once, as the initial value", async () => {
    const h = await harness();
    const host = createAgentsHost(h.ctx);
    saveAgent(h, "user", { triggers: daily, paused: true });
    expect((await host.listAgents({})).agents?.[0]).toMatchObject({ paused: true });
    await host.setAgentPaused({ name: "morning", scope: "user", paused: false });
    expect((await host.listAgents({})).agents?.[0]).toMatchObject({ paused: false });
  });
});

describe("addAgentGrant on an untrusted agent (X6)", () => {
  it("hands a live run only the new rule, never the file's grants", async () => {
    const h = await harness();
    const host = createAgentsHost(h.ctx);
    saveAgent(h, "project", { grants: ["Bash(rm:*)"], triggers: daily }, false);
    const hub = agentRunHub(h.ctx);
    hub.ledger.start({
      sessionId: "live-1",
      agent: "morning",
      projectRoot: h.projectRoot,
      trigger: "schedule",
      startedAt: Date.now(),
      status: "running"
    });
    h.scopes.set("live-1", {
      store: { getState: () => ({}) } as never,
      sendComposer: vi.fn(),
      enqueued: []
    });
    const set = vi.spyOn(h.ctx.permissionPolicy, "setSessionRules");
    await host.addAgentGrant({ name: "morning", scope: "project", rule: "Read" });
    expect(set).toHaveBeenCalledTimes(1);
    expect(set.mock.calls[0]![1]).toHaveLength(1);
  });
});

describe("runAgent refusals (W6)", () => {
  it("carries facts, not strings, for trust and busy refusals", async () => {
    const h = await harness();
    const host = createAgentsHost(h.ctx);
    saveAgent(h, "project", { mode: "script", script: "ls", grants: ["Bash(ls)"] }, false);
    const untrusted = await host.runAgent({ name: "morning" });
    expect(untrusted.success).toBe(false);
    expect(untrusted.blocked?.problems).toContainEqual({ code: "needs_trust", subject: "morning" });
  });
});

describe("dry runs (W2, W15)", () => {
  it("never deliver the answer as a file", async () => {
    const h = await harness();
    const entry = saveAgent(h, "project", { deliver: ["file"] });
    await startAgentRun(h.ctx, { entry, project: project(h), kind: "test", dryRun: true });
    const { store } = h.scopes.get("run-1")!;
    store.setState((prev) => ({
      ...prev,
      messages: [...prev.messages, { id: "a1", role: "assistant", text: "Done." } as never],
      generating: false,
      lastRunOutcome: "completed"
    }));
    h.activityListeners.forEach((listener) => listener());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(agentRunHub(h.ctx).ledger.get("run-1")?.deliveredFile).toBeUndefined();
  });

  it("suggests the trigger folder and the library instead of transient files", () => {
    const home = { projectId: "p", root: "/chats/a" };
    const triggers = [{ kind: "folder", path: "/data/inbox" }];
    expect(
      folderAgentRule("Read(//data/inbox/a [1].pdf)".replace(" [1]", "[[]1[]]"), triggers, home)
    ).toBe("Read(//data/inbox/**)");
    expect(folderAgentRule("Edit(//chats/a/library/agent-runs/x/1.md)", triggers, home)).toBe(
      "Edit(//chats/a/library/**)"
    );
    expect(folderAgentRule("Read(//elsewhere/a.pdf)", triggers, home)).toBe(
      "Read(//elsewhere/a.pdf)"
    );
    expect(folderAgentRule("Read(//data/inbox/a.pdf)", [], home)).toBe("Read(//data/inbox/a.pdf)");
  });
});

describe("status (W9, W17)", () => {
  it("lists imported agents with their trust state and fills projectId per agent", async () => {
    const h = await harness();
    const dir = path.join(h.projectRoot, ".claude", "agents");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      path.join(dir, "imported.md"),
      "---\nname: imported\ndescription: Imported\ngrants: [Read]\n---\nDo it.\n"
    );
    const host = createAgentsHost(h.ctx);
    const listed = (await host.listAgents({ projectId: "proj-a" })).agents ?? [];
    expect(listed.map((a) => [a.name, a.projectId])).toContainEqual(["imported", "proj-a"]);
    const status = agentRunHub(h.ctx).status();
    expect(status.agents.find((a) => a.name === "imported")).toMatchObject({
      projectId: "proj-a",
      trust: "untrusted"
    });
  });
});

describe("folder paths (X11)", () => {
  const home = "/Users/me";
  const configDir = "/Users/me/Library/Application Support/Mokun";

  it("denies credential stores, the config dir and broad system roots", () => {
    for (const secret of [
      "~/.ssh",
      "~/.aws/sso",
      "~/.gnupg",
      "~/.config/gcloud",
      "~/Library/Keychains"
    ]) {
      expect(folderPathProblem(secret, home, configDir)).toBe("system_folder");
    }
    expect(folderPathProblem(configDir, home, configDir)).toBe("system_folder");
    expect(folderPathProblem(`${configDir}/agents`, home, configDir)).toBe("system_folder");
    for (const broad of ["/Users", "/private", "/var"]) {
      expect(folderPathProblem(broad, home, configDir)).toBe("too_broad");
    }
    for (const system of ["/Library/Caches", "/System", "/etc", "/usr/local", "/private/etc"]) {
      expect(folderPathProblem(system, home, configDir)).toBe("system_folder");
    }
    expect(folderPathProblem("~/Inbox", home, configDir)).toBeUndefined();
  });

  it("sees through a symlink and a different spelling of the case", async () => {
    const base = await makeTempDir("mokun-folder-sym-");
    const fakeHome = path.join(base, "home");
    mkdirSync(path.join(fakeHome, ".ssh"), { recursive: true });
    symlinkSync(path.join(fakeHome, ".ssh"), path.join(fakeHome, "innocent"));
    expect(folderPathProblem(path.join(fakeHome, "innocent"), fakeHome, "/nowhere")).toBe(
      "system_folder"
    );
    if (process.platform === "darwin" || process.platform === "win32") {
      expect(folderPathProblem(path.join(fakeHome, ".SSH"), fakeHome, "/nowhere")).toBe(
        "system_folder"
      );
    }
  });
});

describe("launch failure and queue (Q3, Q4, Q17)", () => {
  it("marks a run failed when something after the ledger record throws", async () => {
    const h = await harness();
    const entry = saveAgent(h, "project", { session: "same", deliver: ["file"] });
    h.attachmentKinds.set("att-1", "document");
    // The persistent chat is answering and cannot queue: the queue throws.
    await startAgentRun(h.ctx, { entry, project: project(h), kind: "manual" });
    h.scopes.get("run-1")!.store.setState((prev) => ({ ...prev, generating: true }));
    h.scopes.get("run-1")!.enqueued.push = () => {
      throw new Error("queue exploded");
    };
    const second = await startAgentRun(h.ctx, {
      entry,
      project: project(h),
      kind: "manual",
      attachments: ["att-1"]
    });
    expect(second.status).toBe("started");
    const run = agentRunHub(h.ctx).ledger.get("run-1");
    expect(run).toMatchObject({ status: "failed", error: "queue exploded" });
    expect(h.attachmentCalls.releaseRun).toContainEqual(["att-1"]);
  });

  it("settles a removed queue item as cancelled, not as the turn in front of it", async () => {
    const dir = await makeTempDir("mokun-queue-removed-");
    const ledger = new AgentRunLedger(dir);
    ledger.start({
      sessionId: "s",
      agent: "a",
      projectRoot: "/r",
      trigger: "schedule",
      startedAt: 1000,
      status: "running",
      queuedItemId: "q1"
    });
    const idle = {
      generating: false,
      phase: "idle",
      pendingPermission: false,
      pendingUserInput: false,
      outcome: "completed"
    } as never;
    ledger.applyActivity("s", idle, Date.now() + 120_000, undefined, "gone");
    expect(ledger.get("s")).toMatchObject({ status: "cancelled", error: "queue_removed" });
  });
});

describe("ledger (Q1, Q2, Q10-Q13, Q19)", () => {
  it("treats a run older than the boot as dead where ps cannot tell", async () => {
    const dir = await makeTempDir("mokun-orphan-boot-");
    const ledger = new AgentRunLedger(dir);
    const base = {
      agent: "a",
      projectRoot: "/r",
      trigger: "schedule" as const,
      status: "running" as const
    };
    ledger.start({ ...base, sessionId: "old", startedAt: 1_000, pid: 4242 });
    ledger.start({ ...base, sessionId: "new", startedAt: 900_000, pid: 4242 });
    const settled = ledger.settleOrphans({
      isAlive: () => true,
      startedAtOf: () => undefined,
      chatExists: () => true,
      bootedAt: 500_000
    });
    expect(settled).toEqual(["old"]);
  });

  it("keeps a live run of this process across a sleep (start time is recorded once)", async () => {
    const { ownProcessStartedAt, processStartedAt } = await import("../process-liveness.js");
    const first = ownProcessStartedAt();
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 8 * 3_600_000);
    try {
      expect(ownProcessStartedAt()).toBe(first);
      expect(await processStartedAt(process.pid)).toBe(first);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not prune an agent whose file still exists but stopped parsing", async () => {
    const dir = await makeTempDir("mokun-prune-");
    const ledger = new AgentRunLedger(dir);
    ledger.setLastScheduledAt("/r", "gone", "k", "2026-11-01T00:00:00.000Z");
    ledger.setLastScheduledAt("/r", "broken", "k", "2026-11-01T00:00:00.000Z");
    const brokenFile = path.join(dir, "broken.md");
    writeFileSync(brokenFile, "not a definition");
    const keep = {
      entry: { name: "other", path: "/x/other.md", triggers: [] }
    } as unknown as ScheduledAgent;
    const knownPaths = new Map([["/r\nbroken", brokenFile]]);
    pruneLedger(ledger, [keep], () => ({ root: "/r" }), ["/r"], {
      knownPaths,
      candidatePaths: () => []
    });
    expect(ledger.lastScheduledAt("/r", "broken", "k")).toBeDefined();
    expect(ledger.lastScheduledAt("/r", "gone", "k")).toBeUndefined();
  });

  it("groups retention by project root and agent", () => {
    const runs = Array.from({ length: 52 }, (_, i) => i + 1).map((n) => ({
      sessionId: `a${n}`,
      agent: "same",
      projectRoot: "/a",
      trigger: "schedule" as const,
      startedAt: n,
      status: "completed" as const
    }));
    const other = [5, 6].map((n) => ({
      ...runs[0]!,
      sessionId: `b${n}`,
      projectRoot: "/b",
      startedAt: n
    }));
    const updateMany = vi.fn();
    const picked = applyRunRetention({ all: () => [...runs, ...other], updateMany });
    expect(picked.sort()).toEqual(["a1", "a2"]);
  });

  it("does not collapse a new skip into a record the user opened", async () => {
    const dir = await makeTempDir("mokun-skip-opened-");
    const ledger = new AgentRunLedger(dir);
    const skip = { projectRoot: "/r", agent: "a", trigger: "schedule" as const, reason: "busy" };
    ledger.recordSkipped({ ...skip, scheduledFor: "2026-11-01T08:00:00.000Z", now: 1000 });
    ledger.noteOpened(ledger.runsOf("/r", "a")[0]!.sessionId, 1500);
    ledger.recordSkipped({ ...skip, scheduledFor: "2026-11-02T08:00:00.000Z", now: 2000 });
    expect(ledger.runsOf("/r", "a")).toHaveLength(2);
  });
});

describe("scheduler once (Q7) and lock (Q11)", () => {
  afterEach(() => vi.useRealTimers());

  it("keeps a blocked once pending and runs it after the block lifts", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-02T07:00:00Z"));
    const dir = await makeTempDir("mokun-once-blocked-");
    const ledger = new AgentRunLedger(dir);
    const entry = {
      name: "once",
      prompt: "x",
      source: "project",
      triggers: [{ kind: "schedule", every: "once", at: "2026-11-02T06:00:00Z" }]
    } as unknown as AgentCatalogEntry;
    const agentRow: ScheduledAgent = { project: { projectId: "p", root: "/r" }, entry };
    let blocked = true;
    const startRun = vi.fn(
      async (): Promise<AgentRunStart> =>
        blocked
          ? { status: "blocked", reason: "needs_trust:once", problems: [] }
          : { status: "started", sessionId: "s" }
    );
    const scheduler = new AgentScheduler({
      agents: () => [agentRow],
      home: (a) => a.project,
      servedRoots: () => [agentRow].map((a) => a.project.root),
      ledger,
      paused: () => false,
      startRun,
      timeZone: () => "UTC",
      lock: createSchedulerLock(schedulerLockPath(dir), {
        staleMs: LOCK_STALE_MS,
        pid: 1,
        isAlive: () => true
      })
    });
    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(startRun).toHaveBeenCalledTimes(1);
    expect(ledger.all().filter((r) => r.status === "skipped")).toHaveLength(0);
    blocked = false;
    await scheduler.refresh();
    expect(startRun).toHaveBeenCalledTimes(2);
    await scheduler.refresh();
    expect(startRun).toHaveBeenCalledTimes(2);
    scheduler.stop();
  });

  it("does not refresh the heartbeat of a lease another process took over", async () => {
    const dir = await makeTempDir("mokun-lock-");
    const file = schedulerLockPath(dir);
    const mine = createSchedulerLock(file, { staleMs: LOCK_STALE_MS, pid: 1, isAlive: () => true });
    expect(mine.tryAcquire()).toBe(true);
    writeFileSync(file, JSON.stringify({ pid: 2, heartbeatAt: Date.now() }));
    expect(mine.tryAcquire()).toBe(false);
    expect(JSON.parse(readFileSync(file, "utf8")).pid).toBe(2);
  });
});
