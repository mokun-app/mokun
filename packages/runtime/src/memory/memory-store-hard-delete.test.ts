import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { makeTempDirSync } from "@mokun/core/test-support";

import { MemoryService } from "./memory-service.js";

const WS = "ws-hard-delete";
const OTHER = "ws-other";

function makeService(): { svc: MemoryService; dbPath: string } {
  const dbPath = join(makeTempDirSync("mokun-mem-hard-"), "memories.db");
  return { svc: new MemoryService({ dbPath }), dbPath };
}

function seed(svc: MemoryService, workspaceHash: string, topic: string, supersedes?: string) {
  return svc.getStore().create({
    workspaceHash,
    sessionId: "session-1",
    category: "fact",
    topic,
    content: `Invented content for ${topic}`,
    source: "user",
    supersedes
  });
}

/** A replaced pair as the write pipeline leaves it: each record names the other. */
function seedSupersededPair(svc: MemoryService, workspaceHash: string) {
  const store = svc.getStore();
  const older = seed(svc, workspaceHash, "pair-old");
  const newer = seed(svc, workspaceHash, "pair-new", older.id);
  expect(store.markSuperseded(older.id, newer.id)).toBe(true);
  return { older, newer };
}

function rowCount(dbPath: string, sql: string, ...params: string[]): number {
  const raw = new DatabaseSync(dbPath);
  try {
    return (raw.prepare(sql).all(...params) as unknown[]).length;
  } finally {
    raw.close();
  }
}

describe("memory hard delete across supersede links", () => {
  it("hard-deletes either side of a mutually linked supersede pair", () => {
    for (const side of ["older", "newer"] as const) {
      const { svc } = makeService();
      const pair = seedSupersededPair(svc, WS);
      expect(svc.hardDelete(pair[side].id)).toBe(true);
      expect(svc.getById(pair[side].id)).toBeUndefined();
      const survivor = side === "older" ? pair.newer : pair.older;
      expect(svc.getById(survivor.id)?.supersedes).toBeUndefined();
    }
  });

  it("removes the embedding together with the row", () => {
    const { svc, dbPath } = makeService();
    const pair = seedSupersededPair(svc, WS);
    svc.getStore().storeEmbedding(pair.newer.id, "test-model", [0.1, 0.2]);
    expect(svc.hardDelete(pair.newer.id)).toBe(true);
    expect(
      rowCount(dbPath, "SELECT memory_id FROM memory_embeddings WHERE memory_id = ?", pair.newer.id)
    ).toBe(0);
  });

  it("deleteWorkspaceMemories removes live rows and tombstones but keeps other workspaces", () => {
    const { svc, dbPath } = makeService();
    const pair = seedSupersededPair(svc, WS);
    svc.getStore().storeEmbedding(pair.newer.id, "test-model", [0.1, 0.2]);
    const kept = seed(svc, OTHER, "keep");
    const crossLink = seed(svc, OTHER, "points-into-deleted", pair.older.id);

    svc.deleteWorkspaceMemories(WS);

    expect(rowCount(dbPath, "SELECT id FROM memories WHERE workspace_hash = ?", WS)).toBe(0);
    expect(rowCount(dbPath, "SELECT memory_id FROM memory_embeddings")).toBe(0);
    expect(svc.getById(kept.id)).toBeDefined();
    expect(svc.getById(crossLink.id)?.supersedes).toBeUndefined();
  });
});
