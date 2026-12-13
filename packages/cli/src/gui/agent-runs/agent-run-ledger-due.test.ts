import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { pruneLedger } from "./agent-ledger-prune.js";
import { AgentRunLedger } from "./agent-run-ledger.js";
import { pendingWire } from "./agent-status-pending.js";

const ROOT = "/projects/alpha";
const slot = (iso: string, now = 1_000) => ({
  projectRoot: ROOT,
  agent: "daily",
  triggerKey: "day|08:00||",
  iso,
  now,
  due: true
});

describe("due occurrences", () => {
  it("claims a slot and remembers it as due in one step, for one claimant only", async () => {
    const dir = await makeTempDir("mokun-due-ledger-");
    const a = new AgentRunLedger(dir);
    const b = new AgentRunLedger(dir);
    expect(a.claimSlot(slot("2026-11-02T08:00:00.000Z"))).toBe(true);
    expect(b.claimSlot(slot("2026-11-02T08:00:00.000Z"))).toBe(false);
    expect(b.dueOccurrences()).toMatchObject([
      { kind: "schedule", target: "2026-11-02T08:00:00.000Z", attempts: 0, dueAt: 1_000 }
    ]);
    // An older slot never moves the cursor back and is not due.
    expect(a.claimSlot(slot("2026-11-01T08:00:00.000Z"))).toBe(false);
    expect(a.dueOccurrences()).toHaveLength(1);
  });

  it("moves the cursor without a due record for a slot that is only recorded", async () => {
    const ledger = new AgentRunLedger(await makeTempDir("mokun-due-ledger-"));
    expect(ledger.claimSlot({ ...slot("2026-11-02T08:00:00.000Z"), due: false })).toBe(true);
    expect(ledger.dueOccurrences()).toEqual([]);
    expect(ledger.lastScheduledAt(ROOT, "daily", "day|08:00||")).toBe("2026-11-02T08:00:00.000Z");
  });

  it("counts failed attempts, lets a signal bring them forward and forgets a started one", async () => {
    const ledger = new AgentRunLedger(await makeTempDir("mokun-due-ledger-"));
    ledger.claimSlot(slot("2026-11-02T08:00:00.000Z"));
    const [row] = ledger.dueOccurrences();
    ledger.failedDue([row!], { nextAttemptAt: 99_000, reason: "model_unreachable:lan" });
    expect(ledger.dueOccurrences()[0]).toMatchObject({
      attempts: 1,
      nextAttemptAt: 99_000,
      lastReason: "model_unreachable:lan"
    });
    ledger.expediteDue(2_000);
    expect(ledger.dueOccurrences()[0]!.nextAttemptAt).toBe(2_000);
    ledger.settleDue([row!]);
    expect(ledger.dueOccurrences()).toEqual([]);
  });

  it("keeps a file's first look while it stays the same and restarts it when it changes", async () => {
    const ledger = new AgentRunLedger(await makeTempDir("mokun-due-ledger-"));
    const key = { projectRoot: ROOT, agent: "intake", triggerKey: "t", file: "/in/a.pdf" };
    ledger.noteDueFile(key, { size: 5, mtimeMs: 10 }, 1_000);
    ledger.noteDueFile(key, { size: 5, mtimeMs: 10 }, 9_000);
    expect(ledger.dueOccurrences()[0]!.file).toEqual({ size: 5, mtimeMs: 10, lookedAt: 1_000 });
    ledger.noteDueFile(key, { size: 8, mtimeMs: 12 }, 9_000);
    expect(ledger.dueOccurrences()[0]!.file).toEqual({ size: 8, mtimeMs: 12, lookedAt: 9_000 });
  });

  it("hands a file over as seen but keeps a row whose file changed meanwhile", async () => {
    const ledger = new AgentRunLedger(await makeTempDir("mokun-due-ledger-"));
    const id = { projectRoot: ROOT, agent: "intake", triggerKey: "t" };
    ledger.noteDueFile({ ...id, file: "/in/a.pdf" }, { size: 5, mtimeMs: 10 }, 1_000);
    ledger.noteDueFile({ ...id, file: "/in/b.pdf" }, { size: 7, mtimeMs: 11 }, 1_000);
    ledger.noteDueFile({ ...id, file: "/in/b.pdf" }, { size: 9, mtimeMs: 12 }, 2_000);
    ledger.handOverFiles(id, [
      ["/in/a.pdf", { size: 5, mtimeMs: 10 }],
      ["/in/b.pdf", { size: 7, mtimeMs: 11 }]
    ]);
    expect(ledger.dueOccurrences().map((r) => r.target)).toEqual(["/in/b.pdf"]);
    expect(ledger.isSeen("t", "/in/a.pdf", { size: 5, mtimeMs: 10 })).toBe(true);
  });

  it("records a folder baseline once, with the files that were there as seen", async () => {
    const dir = await makeTempDir("mokun-due-ledger-");
    const a = new AgentRunLedger(dir);
    const b = new AgentRunLedger(dir);
    expect(a.hasFolderBaseline("t")).toBe(false);
    const existing = [["/in/old.pdf", { size: 1, mtimeMs: 2 }]] as const;
    expect(a.recordFolderBaseline("t", existing, 1_000)).toBe(true);
    expect(b.recordFolderBaseline("t", existing, 2_000)).toBe(false);
    expect(b.hasFolderBaseline("t")).toBe(true);
    expect(b.isSeen("t", "/in/old.pdf", { size: 1, mtimeMs: 2 })).toBe(true);
  });

  it("prunes the due occurrences and baselines of triggers that no longer exist", async () => {
    const ledger = new AgentRunLedger(await makeTempDir("mokun-due-ledger-"));
    ledger.claimSlot(slot("2026-11-02T08:00:00.000Z"));
    const gone = `${ROOT}\ndaily\n/in/gone\n\nfalse`;
    ledger.recordFolderBaseline(gone, [], 1);
    const entry = {
      name: "daily",
      prompt: "p",
      source: "project",
      triggers: [{ kind: "schedule", every: "day", at: "09:00" }]
    };
    pruneLedger(
      ledger,
      [{ project: { projectId: "a", root: ROOT }, entry } as never],
      (a) => a.project,
      [ROOT]
    );
    expect(ledger.dueOccurrences()).toEqual([]);
    expect(ledger.hasFolderBaseline(gone)).toBe(false);
  });
});

describe("pending wire", () => {
  it("shows a due slot and groups the files of one folder trigger", () => {
    const base = { projectRoot: ROOT, agent: "a", dueAt: Date.parse("2026-11-02T08:00:00Z") };
    const wire = pendingWire([
      {
        ...base,
        kind: "schedule",
        triggerKey: "s",
        target: "2026-11-02T08:00:00.000Z",
        attempts: 2,
        nextAttemptAt: Date.parse("2026-11-02T08:07:00Z"),
        lastReason: "model_unreachable:lan"
      },
      { ...base, kind: "folder", triggerKey: "f", target: "/in/1", attempts: 0, nextAttemptAt: 5 },
      { ...base, kind: "folder", triggerKey: "f", target: "/in/2", attempts: 3, nextAttemptAt: 9 }
    ]);
    expect(wire).toHaveLength(2);
    expect(wire[0]).toMatchObject({
      kind: "schedule",
      dueSince: "2026-11-02T08:00:00.000Z",
      scheduledFor: "2026-11-02T08:00:00.000Z",
      attempts: 2,
      nextAttemptAt: "2026-11-02T08:07:00.000Z",
      reason: "model_unreachable:lan"
    });
    expect(wire[1]).toMatchObject({ kind: "folder", fileCount: 2, attempts: 3 });
  });
});
