import { existsSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import type { SessionActivity } from "../session/session-activity.js";
import { describe, expect, it, vi } from "vitest";

import { AgentRunLedger } from "./agent-run-ledger.js";
import { statusFromActivity } from "./agent-run-settle.js";
import { ledgerDbPath } from "./agent-run-ledger-store.js";
import { legacyLedgerPath } from "./agent-run-ledger-import.js";

const ROOT = "/chats/project-a";

const idle: SessionActivity = {
  status: "idle",
  generating: false,
  phase: "idle",
  pendingPermission: false,
  pendingUserInput: false
};

function run(sessionId: string, startedAt: number, extra: object = {}) {
  return {
    sessionId,
    agent: "morning",
    projectRoot: ROOT,
    trigger: "schedule" as const,
    startedAt,
    status: "running" as const,
    ...extra
  };
}

describe("statusFromActivity", () => {
  it("follows asks, generation and the settled outcome", () => {
    expect(statusFromActivity("running", { ...idle, pendingPermission: true })).toBe("waiting");
    expect(statusFromActivity("running", { ...idle, pendingUserInput: true })).toBe("waiting");
    expect(statusFromActivity("waiting", { ...idle, generating: true })).toBe("running");
    expect(statusFromActivity("running", { ...idle, outcome: "completed" })).toBe("completed");
    expect(statusFromActivity("running", { ...idle, outcome: "blocked" })).toBe("failed");
    expect(statusFromActivity("running", { ...idle, outcome: "failed" })).toBe("failed");
    expect(statusFromActivity("running", { ...idle, outcome: "cancelled" })).toBe("cancelled");
  });

  it("keeps a run running before its first turn and finished runs finished", () => {
    expect(statusFromActivity("running", idle)).toBe("running");
    expect(statusFromActivity("running", undefined)).toBe("running");
    expect(statusFromActivity("completed", { ...idle, generating: true })).toBe("completed");
    expect(statusFromActivity("failed", { ...idle, pendingPermission: true })).toBe("failed");
  });
});

describe("AgentRunLedger", () => {
  it("round-trips runs, their status and the last scheduled time through the database", async () => {
    const dir = await makeTempDir("mokun-ledger-");
    const ledger = new AgentRunLedger(dir);
    ledger.start(run("s1", 100, { scheduledFor: "2026-11-09T08:00:00.000Z" }));
    ledger.applyActivity("s1", { ...idle, pendingPermission: true }, 150);
    ledger.setLastScheduledAt(ROOT, "morning", "0", "2026-11-09T08:00:00.000Z");

    const reopened = new AgentRunLedger(dir);
    expect(reopened.get("s1")).toMatchObject({
      status: "waiting",
      scheduledFor: "2026-11-09T08:00:00.000Z"
    });
    expect(reopened.lastScheduledAt(ROOT, "morning", "0")).toBe("2026-11-09T08:00:00.000Z");
  });

  it("moves a run through waiting, running and completed and stamps the end once", async () => {
    const ledger = new AgentRunLedger(await makeTempDir("mokun-ledger-"));
    ledger.start(run("s1", 100));
    ledger.applyActivity("s1", { ...idle, pendingPermission: true });
    expect(ledger.get("s1")?.status).toBe("waiting");
    ledger.applyActivity("s1", { ...idle, generating: true });
    expect(ledger.get("s1")?.status).toBe("running");
    ledger.applyActivity("s1", { ...idle, outcome: "completed" }, 900);
    expect(ledger.get("s1")).toMatchObject({ status: "completed", endedAt: 900 });
    ledger.applyActivity("s1", { ...idle, generating: true }, 950);
    expect(ledger.get("s1")).toMatchObject({ status: "completed", endedAt: 900 });
  });

  it("records the failure notice of a failed run", async () => {
    const ledger = new AgentRunLedger(await makeTempDir("mokun-ledger-"));
    ledger.start(run("s1", 100));
    ledger.applyActivity("s1", { ...idle, outcome: "failed", error: "provider down" });
    expect(ledger.get("s1")).toMatchObject({ status: "failed", error: "provider down" });
  });

  it("lists one agent's runs newest first, skipped occurrences included", async () => {
    const ledger = new AgentRunLedger(await makeTempDir("mokun-ledger-"));
    ledger.start(run("old", 100, { status: "completed" }));
    ledger.start(run("new", 300));
    ledger.start({ ...run("other", 200), agent: "evening" });
    ledger.recordSkipped({
      projectRoot: ROOT,
      agent: "morning",
      trigger: "schedule",
      scheduledFor: "2026-11-09T08:00:00.000Z",
      reason: "agent_busy",
      now: 200
    });
    expect(ledger.runsOf(ROOT, "morning").map((r) => r.status)).toEqual([
      "running",
      "skipped",
      "completed"
    ]);
    expect(ledger.runsOf("/chats/elsewhere", "morning")).toEqual([]);
  });

  it("notes the first open only and notifies listeners per change", async () => {
    const ledger = new AgentRunLedger(await makeTempDir("mokun-ledger-"));
    const listener = vi.fn();
    ledger.onChange(listener);
    ledger.start(run("s1", 100));
    ledger.noteOpened("s1", 500);
    ledger.noteOpened("s1", 900);
    expect(ledger.get("s1")?.openedAt).toBe(500);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("fails runs whose process is gone and keeps the live ones", async () => {
    const ledger = new AgentRunLedger(await makeTempDir("mokun-ledger-"));
    ledger.start(run("dead", 100, { pid: 111 }));
    ledger.start(run("alive", 110, { pid: 222 }));
    ledger.start(run("unowned", 120));
    ledger.start(run("done", 130, { status: "completed", pid: 111 }));
    ledger.settleOrphans(
      { isAlive: (pid) => pid === 222, chatExists: () => true, ownPid: 333 },
      999
    );
    expect(ledger.get("dead")).toMatchObject({
      status: "failed",
      error: "interrupted",
      endedAt: 999
    });
    expect(ledger.get("unowned")?.status).toBe("failed");
    expect(ledger.get("alive")?.status).toBe("running");
    expect(ledger.get("done")?.status).toBe("completed");
  });

  it("sees what another runtime wrote to the shared database", async () => {
    const dir = await makeTempDir("mokun-ledger-");
    const first = new AgentRunLedger(dir);
    const second = new AgentRunLedger(dir);
    first.start(run("s1", 100));
    expect(second.get("s1")).toBeDefined();
    second.start(run("s2", 200));
    expect(first.runsOf(ROOT, "morning").map((r) => r.sessionId)).toEqual(["s2", "s1"]);
  });

  it("sets a damaged database aside and starts empty", async () => {
    const dir = await makeTempDir("mokun-ledger-");
    const seed = new AgentRunLedger(dir);
    seed.start(run("s1", 100));
    seed.close();
    writeFileSync(ledgerDbPath(dir), "this is not a database file");
    const reopened = new AgentRunLedger(dir);
    expect(reopened.all()).toEqual([]);
    reopened.start(run("s2", 200));
    expect(new AgentRunLedger(dir).get("s2")).toBeDefined();
    expect(readdirSync(path.dirname(ledgerDbPath(dir))).some((f) => f.includes(".corrupt-"))).toBe(
      true
    );
  });

  it("settles a run whose pid now belongs to another process, and a run whose chat is gone", async () => {
    const ledger = new AgentRunLedger(await makeTempDir("mokun-ledger-"));
    ledger.start(run("reused", 100, { pid: 222, pidStartedAt: 1_000_000 }));
    ledger.start(run("lost", 110, { pid: 333 }));
    ledger.start(run("kept", 120, { pid: 333 }));
    ledger.start(run("foreign", 130, { pid: 222, pidStartedAt: 5_000_000 }));
    const settled = ledger.settleOrphans(
      {
        isAlive: () => true,
        startedAtOf: (pid) => (pid === 222 ? 5_000_000 : undefined),
        chatExists: (id) => id !== "lost",
        ownPid: 333
      },
      999
    );
    expect(settled.sort()).toEqual(["lost", "reused"]);
    expect(ledger.get("reused")).toMatchObject({ status: "failed", error: "interrupted" });
    expect(ledger.get("lost")).toMatchObject({ status: "cancelled", error: "chat_deleted" });
    expect(ledger.get("kept")?.status).toBe("running");
    expect(ledger.get("foreign")?.status).toBe("running");
  });

  it("settles a deleted run chat and marks an archived one", async () => {
    const ledger = new AgentRunLedger(await makeTempDir("mokun-ledger-"));
    ledger.start(run("live", 100));
    ledger.start(run("done", 110, { status: "completed" }));
    ledger.settleChatRemoved("live", "deleted", 500);
    ledger.settleChatRemoved("done", "archived");
    expect(ledger.get("live")).toMatchObject({ status: "cancelled", archived: true, endedAt: 500 });
    expect(ledger.get("done")).toMatchObject({ status: "completed", archived: true });
  });

  it("collapses consecutive identical skips into one counted record", async () => {
    const ledger = new AgentRunLedger(await makeTempDir("mokun-ledger-"));
    const skip = (now: number, reason = "agent_busy") =>
      ledger.recordSkipped({
        projectRoot: ROOT,
        agent: "morning",
        trigger: "schedule",
        reason,
        scheduledFor: new Date(now).toISOString(),
        now
      });
    skip(1_000);
    skip(2_000);
    skip(3_000);
    expect(ledger.runsOf(ROOT, "morning")).toHaveLength(1);
    expect(ledger.runsOf(ROOT, "morning")[0]).toMatchObject({
      skipCount: 3,
      startedAt: 1_000,
      endedAt: 3_000
    });
    skip(4_000, "missed");
    ledger.start(run("real", 5_000, { status: "completed" }));
    skip(6_000);
    expect(ledger.runsOf(ROOT, "morning")).toHaveLength(4);
  });

  it("keeps real runs when thousands of skips pile up", async () => {
    const ledger = new AgentRunLedger(await makeTempDir("mokun-ledger-"));
    ledger.start(run("real-1", 10, { status: "completed" }));
    for (let i = 0; i < 300; i++) {
      // Alternating reasons defeat the collapse: every call is a new record.
      ledger.recordSkipped({
        projectRoot: ROOT,
        agent: "morning",
        trigger: "schedule",
        reason: i % 2 ? "a" : "b",
        now: 100 + i
      });
    }
    expect(ledger.get("real-1")).toBeDefined();
    expect(ledger.all().filter((r) => r.status === "skipped").length).toBeLessThanOrEqual(50);
  });

  it("keeps the writes of two ledgers on one database", async () => {
    const dir = await makeTempDir("mokun-ledger-");
    const a = new AgentRunLedger(dir);
    const b = new AgentRunLedger(dir);
    a.start(run("from-a", 100));
    b.start(run("from-b", 200));
    a.noteGrantUsed("from-a", "Read", 1);
    a.noteGrantUsed("from-a", "Read", 2);
    b.update("from-b", { status: "completed", endedAt: 300 });
    b.setLastScheduledAt(ROOT, "morning", "0", "2026-11-09T08:00:00.000Z");
    a.setLastScheduledAt(ROOT, "morning", "0", "2026-11-08T08:00:00.000Z");
    expect(a.get("from-a")?.usedGrants).toEqual(["Read"]);
    expect(a.get("from-b")).toMatchObject({ status: "completed", endedAt: 300 });
    expect(b.grantLastUsedAt(ROOT, "morning", ["Read"])).toEqual({ Read: 2 });
    // The cursor never moves back, whichever instance wrote last.
    expect(b.lastScheduledAt(ROOT, "morning", "0")).toBe("2026-11-09T08:00:00.000Z");
  });

  it("lets exactly one of two ledgers claim a schedule slot", async () => {
    const dir = await makeTempDir("mokun-ledger-");
    const a = new AgentRunLedger(dir);
    const b = new AgentRunLedger(dir);
    const slot = "2026-11-09T08:00:00.000Z";
    expect(a.claimSchedule(ROOT, "morning", "0", slot)).toBe(true);
    expect(b.claimSchedule(ROOT, "morning", "0", slot)).toBe(false);
    expect(b.claimSchedule(ROOT, "morning", "0", "2026-11-08T08:00:00.000Z")).toBe(false);
    expect(b.claimSchedule(ROOT, "morning", "0", "2026-11-10T08:00:00.000Z")).toBe(true);
    expect(a.lastScheduledAt(ROOT, "morning", "0")).toBe("2026-11-10T08:00:00.000Z");
  });

  it("records many writes as one transaction and one notification", async () => {
    const ledger = new AgentRunLedger(await makeTempDir("mokun-ledger-"));
    const listener = vi.fn();
    ledger.onChange(listener);
    ledger.batch(() => {
      for (let i = 0; i < 20; i++) {
        ledger.recordSkipped({
          projectRoot: ROOT,
          agent: "morning",
          trigger: "schedule",
          reason: i % 2 ? "a" : "b",
          now: 100 + i
        });
      }
    });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(ledger.runsOf(ROOT, "morning")).toHaveLength(20);
    ledger.batch(() => {
      ledger.start(run("x", 500));
      throw new Error("boom");
    });
    expect(ledger.get("x")).toBeUndefined();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("keeps the skipped records of one slot apart per project", async () => {
    const ledger = new AgentRunLedger(await makeTempDir("mokun-ledger-"));
    const slot = "2026-11-09T08:00:00.000Z";
    for (const projectRoot of [ROOT, "/chats/project-b"]) {
      ledger.recordSkipped({
        projectRoot,
        agent: "morning",
        trigger: "schedule",
        scheduledFor: slot,
        reason: "agent_busy",
        now: 100
      });
    }
    const ids = ledger.all().map((r) => r.sessionId);
    expect(new Set(ids).size).toBe(2);
    expect(ids.every((id) => id.startsWith("skipped:"))).toBe(true);
    // The id goes to every client: it tells the projects apart without naming their folders.
    expect(ids.some((id) => id.includes(ROOT) || id.includes("/chats/project-b"))).toBe(false);
    ledger.update(ids[0]!, { archived: true });
    expect(ledger.get(ids[1]!)?.archived).toBeUndefined();
  });

  it("round-trips every field of a run", async () => {
    const dir = await makeTempDir("mokun-ledger-");
    const full = run("full", 100, {
      scheduledFor: "2026-11-09T08:00:00.000Z",
      notifyMode: "always",
      pid: 42,
      pidStartedAt: 7,
      openedAt: 5,
      archived: true,
      quiet: true,
      error: "e",
      deliveryError: "d",
      problems: [{ code: "x", severity: "error", message: "m" }],
      blockedKey: "k",
      deliveredFile: "f.md",
      usedGrants: ["Read"],
      dryRun: true,
      wouldDo: [{ tool: "t", label: "l", access: "write", rule: "r", argsSummary: "a" }],
      neededGrants: ["r"],
      skipCount: 3,
      queuedItemId: "q"
    });
    new AgentRunLedger(dir).start(full as never);
    const { updatedAt, ...stored } = new AgentRunLedger(dir).get("full")!;
    expect(updatedAt).toBeTypeOf("number");
    expect(stored).toEqual(full);
  });

  it("remembers seen files, oldest first out, and answers by signature", async () => {
    const ledger = new AgentRunLedger(await makeTempDir("mokun-ledger-"));
    ledger.markSeen("t", [["/a", { size: 1, mtimeMs: 1.5 }]]);
    expect(ledger.isSeen("t", "/a", { size: 1, mtimeMs: 1.5 })).toBe(true);
    expect(ledger.isSeen("t", "/a", { size: 2, mtimeMs: 1.5 })).toBe(false);
    expect(ledger.isSeen("other", "/a", { size: 1, mtimeMs: 1.5 })).toBe(false);
    const many = Array.from(
      { length: 5001 },
      (_, i) => [`/f${i}`, { size: i, mtimeMs: i }] as const
    );
    ledger.markSeen("t", many);
    expect(ledger.isSeen("t", "/f0", { size: 0, mtimeMs: 0 })).toBe(false);
    expect(ledger.isSeen("t", "/f5000", { size: 5000, mtimeMs: 5000 })).toBe(true);
    expect(ledger.isSeen("t", "/a", { size: 1, mtimeMs: 1.5 })).toBe(false);
  });

  it("keeps same chats, pauses and allowed reads per agent", async () => {
    const dir = await makeTempDir("mokun-ledger-");
    const ledger = new AgentRunLedger(dir);
    ledger.setSameChat(ROOT, "morning", "chat-1");
    ledger.setSameChat(ROOT, "morning", "chat-2");
    ledger.setPaused("k", true);
    ledger.setAllowedReads(ROOT, "morning", { "/x": 2 } as never);
    const other = new AgentRunLedger(dir);
    expect(other.sameChatOf(ROOT, "morning")).toBe("chat-2");
    expect(other.sameChatOf(ROOT, "evening")).toBeUndefined();
    expect(other.pausedOf("k")).toBe(true);
    expect(other.pausedOf("unknown")).toBeUndefined();
    expect(other.allowedReadsOf(ROOT, "morning")).toEqual({ "/x": 2 });
    expect(other.allowedReadsOf(ROOT, "evening")).toEqual({});
  });

  it("works in memory when the database cannot be opened", async () => {
    const dir = await makeTempDir("mokun-ledger-");
    // A directory where the file belongs: the open fails without being corruption.
    mkdirSync(ledgerDbPath(dir), { recursive: true });
    const ledger = new AgentRunLedger(dir);
    ledger.start(run("s1", 100));
    expect(ledger.get("s1")).toBeDefined();
    expect(new AgentRunLedger(await makeTempDir("mokun-ledger-")).get("s1")).toBeUndefined();
  });

  describe("import of the JSON ledger", () => {
    const legacy = {
      version: 1,
      runs: [
        {
          sessionId: "old-1",
          agent: "morning",
          projectRoot: ROOT,
          trigger: "schedule",
          startedAt: 10,
          status: "completed",
          usedGrants: ["Read"]
        },
        { sessionId: 7, agent: "broken" }
      ],
      lastScheduledAt: { [`${ROOT}\nmorning\n0`]: "2026-11-09T08:00:00.000Z" },
      seenFiles: { "trigger-1": { "/inbox/a.txt": [10, 20.5, 99] } },
      sameChats: { [`${ROOT}\nmorning\nsame`]: "chat-9" },
      grantUsedAt: { [`${ROOT}\nmorning\nRead`]: 1234 },
      allowedReads: { [`${ROOT}\nmorning\nreads`]: { "/x": 1 } },
      paused: { pk: { paused: true, at: 5 } },
      stamps: {}
    };

    it("reads the document once and moves it aside", async () => {
      const dir = await makeTempDir("mokun-ledger-");
      mkdirSync(path.dirname(legacyLedgerPath(dir)), { recursive: true });
      writeFileSync(legacyLedgerPath(dir), JSON.stringify(legacy));
      const ledger = new AgentRunLedger(dir);
      expect(ledger.all().map((r) => r.sessionId)).toEqual(["old-1"]);
      expect(ledger.get("old-1")?.usedGrants).toEqual(["Read"]);
      expect(ledger.lastScheduledAt(ROOT, "morning", "0")).toBe("2026-11-09T08:00:00.000Z");
      expect(ledger.isSeen("trigger-1", "/inbox/a.txt", { size: 10, mtimeMs: 20.5 })).toBe(true);
      expect(ledger.sameChatOf(ROOT, "morning")).toBe("chat-9");
      expect(ledger.grantLastUsedAt(ROOT, "morning", ["Read"])).toEqual({ Read: 1234 });
      expect(ledger.allowedReadsOf(ROOT, "morning")).toEqual({ "/x": 1 });
      expect(ledger.pausedOf("pk")).toBe(true);
      expect(existsSync(legacyLedgerPath(dir))).toBe(false);
      const aside = readdirSync(path.dirname(legacyLedgerPath(dir))).filter((f) =>
        f.startsWith("ledger.json.imported")
      );
      expect(aside).toHaveLength(1);
      // A document that reappears is not imported over the database.
      writeFileSync(legacyLedgerPath(dir), JSON.stringify({ ...legacy, runs: [] }));
      ledger.close();
      expect(new AgentRunLedger(dir).all()).toHaveLength(1);
    });

    it("imports nothing from a damaged document and still moves it aside", async () => {
      const dir = await makeTempDir("mokun-ledger-");
      mkdirSync(path.dirname(legacyLedgerPath(dir)), { recursive: true });
      writeFileSync(legacyLedgerPath(dir), "{ not json");
      expect(new AgentRunLedger(dir).all()).toEqual([]);
      expect(existsSync(legacyLedgerPath(dir))).toBe(false);
    });
  });

  it("prunes for the roots it serves, across runtimes", async () => {
    const dir = await makeTempDir("mokun-ledger-");
    const a = new AgentRunLedger(dir);
    const b = new AgentRunLedger(dir);
    a.setLastScheduledAt(ROOT, "gone", "0", "2026-11-09T08:00:00.000Z");
    a.setLastScheduledAt(ROOT, "kept", "0", "2026-11-09T08:00:00.000Z");
    b.prune({
      roots: new Set([ROOT]),
      agents: new Set([`${ROOT}\nkept`]),
      scheduleKeys: new Set([`${ROOT}\nkept\n0`]),
      folderKeys: new Set()
    });
    const reopened = new AgentRunLedger(dir);
    expect(reopened.lastScheduledAt(ROOT, "gone", "0")).toBeUndefined();
    expect(reopened.lastScheduledAt(ROOT, "kept", "0")).toBeDefined();
    // Another runtime's project root is not ours to prune.
    a.setLastScheduledAt("/other", "x", "0", "2026-11-09T08:00:00.000Z");
    b.prune({
      roots: new Set([ROOT]),
      agents: new Set(),
      scheduleKeys: new Set(),
      folderKeys: new Set()
    });
    expect(new AgentRunLedger(dir).lastScheduledAt("/other", "x", "0")).toBeDefined();
  });

  it("keeps a queued run running until its own turn, then follows the chat", async () => {
    const ledger = new AgentRunLedger(await makeTempDir("mokun-ledger-"));
    ledger.start(run("chat", 100, { queuedItemId: "q1" }));
    const done = { ...idle, outcome: "completed" as const };
    // The turn in front finished; the queued item is still waiting.
    ledger.applyActivity("chat", done, 200, undefined, "queued");
    expect(ledger.get("chat")?.status).toBe("running");
    // Picked up and running.
    ledger.applyActivity("chat", { ...idle, generating: true }, 210, undefined, "running");
    expect(ledger.get("chat")?.queuedItemId).toBeUndefined();
    ledger.applyActivity("chat", done, 300);
    expect(ledger.get("chat")?.status).toBe("completed");
  });
});
