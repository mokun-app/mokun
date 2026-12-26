import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it, vi } from "vitest";

import { LedgerBookkeeping } from "./agent-run-ledger-bookkeeping.js";
import { noteDryCall, noteGrantUsed } from "./agent-run-ledger-calls.js";
import { LedgerDb } from "./agent-run-ledger-db.js";
import type { LedgerRun } from "./agent-run-ledger-doc.js";
import { LedgerDue } from "./agent-run-ledger-due.js";
import { LedgerRuns } from "./agent-run-ledger-runs.js";
import {
  applyActivity,
  settleChatRemoved,
  settleOrphans,
  settleReleasedQueue
} from "./agent-run-ledger-settle.js";
import { recordBlocked, recordSkipped } from "./agent-run-ledger-skips.js";

const ROOT = "/chats/project-a";

function run(sessionId: string, extra: Partial<LedgerRun> = {}): LedgerRun {
  return {
    sessionId,
    agent: "morning",
    projectRoot: ROOT,
    trigger: "schedule",
    startedAt: 100,
    status: "running",
    ...extra
  };
}

/** The database with its collaborators, and a count of the change notifications. */
async function open() {
  const database = new LedgerDb(await makeTempDir("mokun-ledger-parts-"));
  const heard = vi.fn();
  database.onChange(heard);
  return { database, heard, runs: new LedgerRuns(database) };
}

describe("LedgerDb.write", () => {
  it("notifies once after the outermost commit", async () => {
    const { database, heard } = await open();
    database.batch(() => {
      database.write(() => database.changed(), undefined);
      database.write(() => database.changed(), undefined);
      expect(heard).not.toHaveBeenCalled();
    });
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("rolls a failed write back, returns the fallback and tells nobody", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { database, heard, runs } = await open();
    const result = database.write(() => {
      runs.start(run("s1"));
      throw new Error("boom");
    }, "fallback");
    expect(result).toBe("fallback");
    expect(runs.all()).toEqual([]);
    expect(heard).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe("LedgerRuns", () => {
  it("notifies only for a patch that hits a run, and notes the first open only", async () => {
    const { heard, runs } = await open();
    runs.start(run("s1"));
    heard.mockClear();
    runs.update("nobody", { archived: true });
    expect(heard).not.toHaveBeenCalled();
    runs.noteOpened("s1", 500);
    runs.noteOpened("s1", 900);
    expect(runs.get("s1")?.openedAt).toBe(500);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("replaces the one record of a persistent chat", async () => {
    const { runs } = await open();
    runs.start(run("chat", { status: "completed", openedAt: 1 }));
    runs.restart("chat", run("chat", { startedAt: 200 }));
    expect(runs.all()).toHaveLength(1);
    expect(runs.get("chat")).toMatchObject({ startedAt: 200, status: "running" });
    expect(runs.get("chat")?.openedAt).toBeUndefined();
  });
});

describe("occurrences without a run", () => {
  it("counts identical skips and records an unchanged blockage once", async () => {
    const deps = await open();
    const skipped = { projectRoot: ROOT, agent: "morning", trigger: "schedule" as const };
    recordSkipped(deps, { ...skipped, reason: "agent_busy", now: 100 });
    recordSkipped(deps, { ...skipped, reason: "agent_busy", now: 200 });
    expect(deps.runs.all()).toMatchObject([{ skipCount: 2, startedAt: 100, endedAt: 200 }]);
    const blocked = { ...skipped, problems: [], reason: "no_model", blockedKey: "k", now: 300 };
    expect(recordBlocked(deps, blocked)).toBe(true);
    expect(recordBlocked(deps, { ...blocked, now: 400 })).toBe(false);
    expect(recordBlocked(deps, { ...blocked, blockedKey: "other", now: 500 })).toBe(true);
    expect(deps.runs.all().filter((r) => r.status === "blocked")).toHaveLength(2);
  });
});

describe("what a run's calls leave", () => {
  it("notifies a repeated grant use at most once a minute", async () => {
    const deps = await open();
    deps.runs.start(run("s1"));
    deps.heard.mockClear();
    noteGrantUsed(deps, "s1", "Bash(git :*)", 1_000);
    noteGrantUsed(deps, "s1", "Bash(git:*)", 2_000);
    expect(deps.heard).toHaveBeenCalledTimes(1);
    noteGrantUsed(deps, "s1", "Bash(git:*)", 63_000);
    expect(deps.heard).toHaveBeenCalledTimes(2);
    expect(deps.runs.get("s1")?.usedGrants).toEqual(["Bash(git :*)"]);
  });

  it("asks for a grant only for an uncovered call the user did not decline", async () => {
    const deps = await open();
    deps.runs.start(run("s1"));
    const note = { tool: "Write", label: "w", argsSummary: "a", simulated: false, covered: false };
    noteDryCall(deps, "s1", { ...note, rule: "Write(/a)", declined: true });
    noteDryCall(deps, "s1", { ...note, rule: "Write(/b)" });
    noteDryCall(deps, "s1", { ...note, rule: "Write(/b)", simulated: true });
    expect(deps.runs.get("s1")?.neededGrants).toEqual(["Write(/b)"]);
    expect(deps.runs.get("s1")?.wouldDo).toMatchObject([{ rule: "Write(/b)" }]);
  });
});

describe("settling run records", () => {
  const completed = {
    status: "idle" as const,
    generating: false,
    phase: "idle" as const,
    pendingPermission: false,
    pendingUserInput: false,
    outcome: "completed" as const
  };

  it("reads the final answer only for the change that completes the run", async () => {
    const deps = await open();
    deps.runs.start(run("s1", { queuedItemId: "q" }));
    const answer = vi.fn(() => "[NOTHING_NEW]");
    applyActivity(deps, "s1", completed, 200, answer, "queued");
    expect(answer).not.toHaveBeenCalled();
    applyActivity(deps, "s1", completed, 300, answer, "running");
    applyActivity(deps, "s1", completed, 400, answer);
    expect(answer).toHaveBeenCalledTimes(1);
    expect(deps.runs.get("s1")).toMatchObject({ status: "completed", quiet: true, endedAt: 300 });
  });

  it("cancels a released queue item and a deleted chat, and fails orphans", async () => {
    const deps = await open();
    deps.runs.start(run("queued", { queuedItemId: "q" }));
    deps.runs.start(run("open"));
    deps.runs.start(run("orphan"));
    settleReleasedQueue(deps, "queued", 200);
    settleChatRemoved(deps, "open", "deleted", 300);
    const probe = { isAlive: () => false, chatExists: () => true };
    expect(settleOrphans(deps, probe, 400)).toEqual(["orphan"]);
    expect(deps.runs.all().map((r) => [r.status, r.error, r.endedAt])).toEqual([
      ["cancelled", "queue_removed", 200],
      ["cancelled", "chat_deleted", 300],
      ["failed", "interrupted", 400]
    ]);
  });
});

describe("LedgerDue", () => {
  async function openDue() {
    const { database, heard } = await open();
    const claimSchedule = vi.fn(() => true);
    const markSeen = vi.fn();
    return {
      database,
      heard,
      claimSchedule,
      markSeen,
      due: new LedgerDue({ database, claimSchedule, markSeen })
    };
  }
  const slot = {
    projectRoot: ROOT,
    agent: "morning",
    triggerKey: "0",
    iso: "2026-11-09T08:00:00.000Z",
    now: 10,
    due: true
  };

  it("remembers a slot only when the claim succeeds", async () => {
    const { due, claimSchedule } = await openDue();
    claimSchedule.mockReturnValueOnce(false);
    expect(due.claimSlot(slot)).toBe(false);
    expect(due.dueOccurrences()).toEqual([]);
    expect(due.claimSlot(slot)).toBe(true);
    expect(due.dueOccurrences()).toMatchObject([{ target: slot.iso, kind: "schedule" }]);
  });

  it("marks handed-over files seen and keeps a file that changed since", async () => {
    const { due, markSeen } = await openDue();
    const key = { projectRoot: ROOT, agent: "morning", triggerKey: "f" };
    due.noteDueFile({ ...key, file: "/in/a" }, { size: 1, mtimeMs: 1 }, 10);
    due.noteDueFile({ ...key, file: "/in/b" }, { size: 2, mtimeMs: 2 }, 10);
    const taken = [
      ["/in/a", { size: 1, mtimeMs: 1 }],
      ["/in/b", { size: 9, mtimeMs: 9 }]
    ] as const;
    due.handOverFiles(key, taken);
    expect(markSeen).toHaveBeenCalledWith("f", taken);
    expect(due.dueOccurrences().map((o) => o.target)).toEqual(["/in/b"]);
  });

  it("takes a folder baseline once", async () => {
    const { due, markSeen } = await openDue();
    expect(due.recordFolderBaseline("f", [], 10)).toBe(true);
    expect(due.recordFolderBaseline("f", [], 20)).toBe(false);
    expect(markSeen).toHaveBeenCalledTimes(1);
    expect(due.hasFolderBaseline("f")).toBe(true);
  });
});

describe("LedgerBookkeeping", () => {
  it("answers a grant's last use by rule identity", async () => {
    const deps = await open();
    deps.runs.start(run("s1"));
    noteGrantUsed(deps, "s1", "Bash(git:*)", 5);
    const bookkeeping = new LedgerBookkeeping(deps.database);
    expect(bookkeeping.grantLastUsedAt(ROOT, "morning", ["Bash(git :*)", "Read"])).toEqual({
      "Bash(git :*)": 5
    });
  });

  it("claims a slot once and prunes what no agent owns, unless it is retained", async () => {
    const { database } = await open();
    const bookkeeping = new LedgerBookkeeping(database);
    expect(bookkeeping.claimSchedule(ROOT, "gone", "0", "2026-11-09T08:00:00.000Z")).toBe(true);
    expect(bookkeeping.claimSchedule(ROOT, "gone", "0", "2026-11-09T08:00:00.000Z")).toBe(false);
    bookkeeping.setSameChat(ROOT, "invalid", "chat-1");
    bookkeeping.prune({
      roots: new Set([ROOT]),
      agents: new Set(),
      scheduleKeys: new Set(),
      folderKeys: new Set(),
      retain: (_root, agent) => agent === "invalid"
    });
    expect(bookkeeping.lastScheduledAt(ROOT, "gone", "0")).toBeUndefined();
    expect(bookkeeping.sameChatOf(ROOT, "invalid")).toBe("chat-1");
  });
});
