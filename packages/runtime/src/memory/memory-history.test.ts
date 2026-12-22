import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { makeTempDirSync } from "@mokun/core/test-support";

import { MemoryService } from "./memory-service.js";
import { RecallMemoriesTool } from "./recall-memories-tool.js";
import { ExtractMemoryTool } from "./extract-memory-tool.js";
import { formatInjectedMemoryLine, parseMemoryDay } from "./memory-record-format.js";
import { MEMORIES_TABLE_BODY } from "./memory-store-schema.js";
import { MEMORY_DB_SCHEMA_VERSION } from "./memory-store-db-init.js";

const WS = "ws-history";
const DAY = 24 * 60 * 60 * 1000;

function makeService(): { svc: MemoryService; dbPath: string } {
  const dbPath = join(makeTempDirSync("mokun-mem-history-"), "memories.db");
  return { svc: new MemoryService({ dbPath }), dbPath };
}

function recallTool(svc: MemoryService): RecallMemoriesTool {
  return new RecallMemoriesTool({ service: svc, workspaceHash: WS });
}

function day(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Rewrite a row's timestamps, as if the write had happened then. */
function backdate(dbPath: string, id: string, fields: Record<string, number>): void {
  const raw = new DatabaseSync(dbPath);
  try {
    for (const [column, value] of Object.entries(fields)) {
      raw.prepare(`UPDATE memories SET ${column} = ? WHERE id = ?`).run(value, id);
    }
  } finally {
    raw.close();
  }
}

/** The cache moved from Redis to SQLite: the same topic saved twice with different content. */
function replaceCacheDecision(svc: MemoryService) {
  const before = svc.create({
    workspaceHash: WS,
    sessionId: "s1",
    category: "decision",
    topic: "cache backend",
    content: "The shop keeps its cart cache in a Redis instance on the staging host."
  });
  const after = svc.create({
    workspaceHash: WS,
    sessionId: "s2",
    category: "decision",
    topic: "cache backend",
    content: "All state lives in one SQLite file; the separate cache server is gone."
  });
  expect(after.superseded).toEqual([before.record.id]);
  return { before: before.record, after: after.record };
}

describe("memory history", () => {
  it("shows what a recalled memory replaced", () => {
    const { svc } = makeService();
    const { before, after } = replaceCacheDecision(svc);

    const result = recallTool(svc).execute({ query: "cache backend" });

    expect(result.memories?.map((memory) => memory.id)).toEqual([after.id]);
    const [replaced] = result.memories?.[0]?.replaced ?? [];
    expect(replaced?.content).toBe(before.content);
    expect(replaced?.replacedAt).toBe(day(Date.now()));
  });

  it("leaves a near-identical retired copy out of the earlier versions", () => {
    const { svc } = makeService();
    const store = svc.getStore();
    const kept = store.create({
      workspaceHash: WS,
      sessionId: "s1",
      category: "fact",
      topic: "build tool",
      content: "The project builds with pnpm and Vite on Node 26."
    });
    const copy = store.create({
      workspaceHash: WS,
      sessionId: "s1",
      category: "fact",
      topic: "build tool",
      content: "The project builds with pnpm and Vite on Node 26"
    });
    store.markSuperseded(copy.id, kept.id);

    const result = recallTool(svc).execute({ query: "build tool" });

    expect(result.memories?.[0]?.replaced).toBeUndefined();
  });

  it("recalls what held on a past day", () => {
    const { svc, dbPath } = makeService();
    const { before, after } = replaceCacheDecision(svc);
    const now = Date.now();
    backdate(dbPath, before.id, { created_at: now - 40 * DAY, deleted_at: now - 10 * DAY });
    backdate(dbPath, after.id, { created_at: now - 10 * DAY });

    const then = recallTool(svc).execute({ query: "cache", asOf: day(now - 20 * DAY) });
    expect(then.memories?.map((memory) => memory.id)).toEqual([before.id]);
    expect(then.memories?.[0]?.replacedAt).toBe(day(now - 10 * DAY));

    const today = recallTool(svc).execute({ query: "cache", asOf: day(now) });
    expect(today.memories?.map((memory) => memory.id)).toEqual([after.id]);

    const earlier = recallTool(svc).execute({ query: "cache", asOf: day(now - 60 * DAY) });
    expect(earlier.memories).toEqual([]);
  });

  it("lists what held on a past day without a query", () => {
    const { svc, dbPath } = makeService();
    const { before, after } = replaceCacheDecision(svc);
    const now = Date.now();
    backdate(dbPath, before.id, { created_at: now - 40 * DAY, deleted_at: now - 10 * DAY });
    backdate(dbPath, after.id, { created_at: now - 10 * DAY });

    const then = recallTool(svc).execute({ asOf: day(now - 20 * DAY) });

    expect(then.memories?.map((memory) => memory.id)).toEqual([before.id]);
  });

  it("refuses an asOf that is not a day", () => {
    const { svc } = makeService();
    const result = recallTool(svc).execute({ query: "cache", asOf: "last spring" });
    expect(result.success).toBe(false);
  });

  it("keeps a replaced record through the purge while its successor is stored", () => {
    const { svc, dbPath } = makeService();
    const { before, after } = replaceCacheDecision(svc);
    backdate(dbPath, before.id, { deleted_at: Date.now() - 90 * DAY });

    expect(svc.getStore().purgeTombstones(30)).toBe(0);
    expect(svc.replacedBy(after.id, 5).map((record) => record.id)).toEqual([before.id]);
  });

  it("a deleted memory takes its earlier versions out of every read", () => {
    const { svc, dbPath } = makeService();
    const { before, after } = replaceCacheDecision(svc);
    const now = Date.now();
    backdate(dbPath, before.id, { created_at: now - 40 * DAY, deleted_at: now - 10 * DAY });

    expect(svc.softDelete(after.id, "Deleted by user")).toBe(true);

    expect(svc.getById(before.id)?.state).toBe("deleted");
    const then = recallTool(svc).execute({ query: "cache", asOf: day(now - 20 * DAY) });
    expect(then.memories).toEqual([]);

    backdate(dbPath, before.id, { deleted_at: now - 90 * DAY });
    backdate(dbPath, after.id, { deleted_at: now - 90 * DAY });
    expect(svc.getStore().purgeTombstones(30)).toBe(2);
  });

  it("hard delete removes the earlier versions with the memory", () => {
    const { svc } = makeService();
    const { before, after } = replaceCacheDecision(svc);

    expect(svc.hardDelete(after.id)).toBe(true);

    expect(svc.getById(after.id)).toBeUndefined();
    expect(svc.getById(before.id)).toBeUndefined();
  });

  it("purges a replaced record whose successor is gone", () => {
    const { svc, dbPath } = makeService();
    const store = svc.getStore();
    const orphan = store.create({
      workspaceHash: WS,
      sessionId: "s1",
      category: "fact",
      topic: "orphan",
      content: "Invented fact whose successor no longer exists."
    });
    const raw = new DatabaseSync(dbPath);
    raw
      .prepare(
        "UPDATE memories SET state = 'superseded', supersedes = NULL, deleted_at = ? WHERE id = ?"
      )
      .run(Date.now() - 90 * DAY, orphan.id);
    raw.close();

    expect(store.purgeTombstones(30)).toBe(1);
  });
});

describe("the day a fact began to hold", () => {
  it("stores a since day and shows it beside the recorded day", () => {
    const { svc } = makeService();
    const tool = new ExtractMemoryTool({ service: svc, workspaceHash: WS, sessionId: "s1" });

    const saved = tool.execute({
      category: "decision",
      topic: "package manager",
      content: "The team installs dependencies with pnpm.",
      since: "2026-03-01"
    });

    expect(saved.record?.validFrom).toBe(Date.UTC(2026, 2, 1));
    const recalled = recallTool(svc).execute({ query: "package manager" });
    expect(recalled.memories?.[0]?.since).toBe("2026-03-01");
    expect(formatInjectedMemoryLine(saved.record!)).toContain(
      `(since 2026-03-01, recorded ${day(Date.now())})`
    );
  });

  it("is recalled for a day between since and the day it was recorded", () => {
    const { svc } = makeService();
    const tool = new ExtractMemoryTool({ service: svc, workspaceHash: WS, sessionId: "s1" });
    const saved = tool.execute({
      category: "decision",
      topic: "package manager",
      content: "The team installs dependencies with pnpm.",
      since: day(Date.now() - 100 * DAY)
    });

    const then = recallTool(svc).execute({ query: "pnpm", asOf: day(Date.now() - 50 * DAY) });

    expect(then.memories?.map((memory) => memory.id)).toEqual([saved.record?.id]);
  });

  it("ignores a since that is no calendar day or lies in the future", () => {
    const { svc } = makeService();
    const tool = new ExtractMemoryTool({ service: svc, workspaceHash: WS, sessionId: "s1" });

    for (const since of ["2026-02-30", "March", day(Date.now() + 5 * DAY)]) {
      const saved = tool.execute({
        category: "fact",
        topic: `topic ${since}`,
        content: `Invented fact for ${since}.`,
        since
      });
      expect(saved.record?.validFrom).toBeUndefined();
    }
    expect(parseMemoryDay("2026-12-22")).toBe(Date.UTC(2026, 11, 22));
  });
});

describe("a database from before the added columns", () => {
  it("gains them on open and keeps its rows", () => {
    const dbPath = join(makeTempDirSync("mokun-mem-added-columns-"), "memories.db");
    const legacy = new DatabaseSync(dbPath);
    legacy.exec(`PRAGMA user_version = ${MEMORY_DB_SCHEMA_VERSION};`);
    legacy.exec(
      `CREATE TABLE memories ${MEMORIES_TABLE_BODY.replace("  valid_from INTEGER,\n", "")};`
    );
    legacy
      .prepare(
        "INSERT INTO memories (id, workspace_hash, session_id, category, topic, content, confidence, source, last_validated_at, created_at, session_id_ref) VALUES ('mem_old', ?, 's1', 'fact', 'old row', 'Invented fact from an older build.', 0.7, 'agent-tool', 1, 1, 's1')"
      )
      .run(WS);
    legacy.close();

    const svc = new MemoryService({ dbPath });

    expect(svc.list({ workspaceHash: WS }).results.map((record) => record.id)).toEqual(["mem_old"]);
    const added = svc.getStore().create({
      workspaceHash: WS,
      sessionId: "s2",
      category: "fact",
      topic: "new row",
      content: "Invented fact from this build.",
      validFrom: Date.UTC(2026, 0, 5)
    });
    expect(svc.list({ workspaceHash: WS }).results.find((r) => r.id === added.id)?.validFrom).toBe(
      Date.UTC(2026, 0, 5)
    );
  });
});
