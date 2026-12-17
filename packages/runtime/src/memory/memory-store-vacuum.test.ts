/**
 * Memory DB vacuum / freelist reclaim tests.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { MemoryStore } from "./memory-store.js";
import { MEMORIES_TABLE_BODY } from "./memory-store-schema.js";

let testDbDir: string;

beforeEach(() => {
  testDbDir = makeTempDirSync("mokun-vacuum-test-");
});

function makeStore(name = "mem"): MemoryStore {
  return new MemoryStore({
    dbPath: join(testDbDir, `${name}-${Math.random().toString(36).slice(2)}.db`)
  });
}

function seedAndDelete(store: MemoryStore, count: number): void {
  const ids: string[] = [];
  const blob = "x".repeat(2500);
  for (let i = 0; i < count; i++) {
    const record = store.create({
      workspaceHash: "vac-ws",
      sessionId: "vac-session",
      category: "fact",
      topic: `topic-${i}-unique-vacuum-marker`,
      content: `${blob} memory-payload-${i}`,
      source: "agent-tool"
    });
    ids.push(record.id);
  }
  for (const id of ids) {
    store.hardDelete(id);
  }
}

describe("memory DB vacuum", () => {
  it("enables incremental auto_vacuum on fresh databases", () => {
    const store = makeStore();
    expect(store.vacuumStats().autoVacuum).toBe(2);
    store.close();
  });

  it("skips reclaim when the freelist is below the threshold", () => {
    const store = makeStore();
    store.create({
      workspaceHash: "vac-ws",
      sessionId: "vac-session",
      category: "fact",
      topic: "tiny",
      content: "one small row",
      source: "user"
    });
    const result = store.reclaimSpace();
    expect(result.mode).toBe("skipped");
    store.close();
  });

  it("reclaims freelist pages with incremental_vacuum after bulk deletes", () => {
    const store = makeStore();
    seedAndDelete(store, 80);
    const before = store.vacuumStats();
    expect(before.freelistCount).toBeGreaterThan(0);

    const result = store.reclaimSpace({ force: true });
    expect(result.mode).toBe("incremental");
    expect(result.after.freelistCount).toBeLessThan(result.before.freelistCount);
    expect(result.after.pageCount).toBeLessThanOrEqual(result.before.pageCount);
    store.close();
  });

  it("runs a full VACUUM to enable incremental on legacy NONE databases", () => {
    const dbPath = join(testDbDir, "legacy.db");
    const legacy = new DatabaseSync(dbPath);
    // Intentionally leave auto_vacuum at NONE (default), then create tables.
    legacy.exec("PRAGMA journal_mode = WAL;");
    legacy.exec(`CREATE TABLE memories ${MEMORIES_TABLE_BODY};`);
    legacy.exec("PRAGMA user_version = 1;");
    legacy
      .prepare(
        `INSERT INTO memories
          (id, workspace_hash, session_id, category, topic, content, confidence, source,
           last_validated_at, created_at, tags, session_id_ref)
         VALUES (?, ?, ?, 'fact', ?, ?, 0.9, 'user', ?, ?, '[]', ?)`
      )
      .run(
        "legacy-1",
        "vac-ws",
        "vac-session",
        "legacy-fts-unique-token-alphabravo",
        "x".repeat(3000),
        Date.now(),
        Date.now(),
        "vac-session"
      );
    legacy.close();

    const store = new MemoryStore({ dbPath });
    expect(store.vacuumStats().autoVacuum).toBe(0);

    // Grow freelist under NONE, then reclaim — should full-VACUUM + flip to incremental.
    seedAndDelete(store, 60);
    const result = store.reclaimSpace({ force: true });
    expect(result.mode).toBe("full");
    expect(store.vacuumStats().autoVacuum).toBe(2);

    // Keep one searchable live row and verify FTS still works after rowid renumber.
    store.create({
      workspaceHash: "vac-ws",
      sessionId: "vac-session",
      category: "fact",
      topic: "post-vacuum-topic",
      content: "legacy-fts-unique-token-alphabravo survives vacuum",
      source: "user"
    });
    const hits = store.search({
      workspaceHash: "vac-ws",
      searchTerm: "alphabravo"
    });
    expect(hits.some((h) => h.content.includes("alphabravo"))).toBe(true);
    store.close();
  });

  it("exposes freelist stats on the store", () => {
    const store = makeStore();
    const stats = store.vacuumStats();
    expect(stats.pageSize).toBeGreaterThan(0);
    expect(stats.pageCount).toBeGreaterThan(0);
    expect(stats.freeRatio).toBeGreaterThanOrEqual(0);
    store.close();
  });
});
