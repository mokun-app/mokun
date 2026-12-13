/**
 * The JSON → Float32 BLOB conversion of `memory_embeddings`: shape of a fresh
 * database, one-time conversion of an older one (time-sliced, crash-safe,
 * idempotent) and unchanged retrieval across it. Fixtures are invented.
 */

import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import type { EmbeddingKind, EmbeddingProvider } from "../embeddings/embedding-provider.js";
import { decodeVector } from "../embeddings/vector-codec.js";
import { CooperativeSlice } from "../utils/cooperative-slice.js";
import {
  memoryEmbeddingsNeedMigration,
  migrateMemoryEmbeddings
} from "./memory-store-vector-migration.js";
import { MemoryService } from "./memory-service.js";
import { MemoryStore } from "./memory-store.js";

const WS = "migration-ws";
const MODEL = "model-m";

afterEach(() => {
  vi.restoreAllMocks();
});

function tempDbPath(): string {
  return join(makeTempDirSync("mokun-mem-vec-"), "memory.db");
}

function createMemories(dbPath: string, count: number, softDeleted: number[] = []): string[] {
  const store = new MemoryStore({ dbPath });
  const ids = createMemoriesIn(store, count);
  for (const index of softDeleted) store.softDelete(ids[index]!);
  store.close();
  return ids;
}

/** Rewrite the embeddings table into the JSON shape older databases have. */
function writeLegacyEmbeddings(dbPath: string, rows: Array<[id: string, json: string]>): void {
  const raw = new DatabaseSync(dbPath);
  raw.exec(`
    DROP TABLE memory_embeddings;
    CREATE TABLE memory_embeddings (
      memory_id TEXT PRIMARY KEY, model TEXT NOT NULL,
      dimensions INTEGER NOT NULL, vector_json TEXT NOT NULL
    );
    CREATE INDEX idx_memory_embeddings_model ON memory_embeddings(model);
  `);
  const insert = raw.prepare("INSERT INTO memory_embeddings VALUES (?, ?, ?, ?)");
  for (const [id, json] of rows) insert.run(id, MODEL, 0, json);
  raw.close();
}

function vectorOf(index: number, dimensions = 6): number[] {
  return Array.from({ length: dimensions }, (_, j) => Math.sin(index * 17 + j) / 3);
}

function readEmbeddings(dbPath: string): Map<string, number[]> {
  const raw = new DatabaseSync(dbPath);
  try {
    const rows = raw.prepare("SELECT memory_id, vector FROM memory_embeddings").all() as Array<{
      memory_id: string;
      vector: Uint8Array;
    }>;
    return new Map(rows.map((row) => [row.memory_id, Array.from(decodeVector(row.vector)!)]));
  } finally {
    raw.close();
  }
}

function tableNames(dbPath: string): string[] {
  const raw = new DatabaseSync(dbPath);
  try {
    const rows = raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{
      name: string;
    }>;
    return rows.map((row) => row.name);
  } finally {
    raw.close();
  }
}

describe("memory_embeddings storage shape", () => {
  it("creates a fresh database with a BLOB vector column and the model index", () => {
    const dbPath = tempDbPath();
    new MemoryStore({ dbPath }).close();

    const raw = new DatabaseSync(dbPath);
    const columns = raw.prepare("PRAGMA table_info(memory_embeddings)").all() as Array<{
      name: string;
      type: string;
      notnull: number;
    }>;
    const indexes = raw.prepare("PRAGMA index_list(memory_embeddings)").all() as Array<{
      name: string;
    }>;
    expect(memoryEmbeddingsNeedMigration(raw)).toBe(false);
    raw.close();

    expect(columns.map((c) => [c.name, c.type, c.notnull])).toEqual([
      ["memory_id", "TEXT", 0],
      ["model", "TEXT", 1],
      ["dimensions", "INTEGER", 1],
      ["vector", "BLOB", 1]
    ]);
    expect(indexes.map((i) => i.name)).toContain("idx_memory_embeddings_model");
  });

  it("stores Float32 bytes and reads them back at Float32 precision", async () => {
    const store = new MemoryStore({ dbPath: tempDbPath() });
    const [id] = createMemoriesIn(store, 1);
    store.storeEmbedding(id!, MODEL, [0.1, 1 / 3, -2]);

    const [loaded] = await store.loadEmbeddingsForWorkspaces(MODEL, [WS]);
    store.close();

    expect(loaded?.vector).toEqual(Array.from(Float32Array.of(0.1, 1 / 3, -2)));
  });
});

function createMemoriesIn(store: MemoryStore, count: number): string[] {
  return Array.from(
    { length: count },
    (_, i) =>
      store.create({
        workspaceHash: WS,
        sessionId: "migration-session",
        category: "fact",
        topic: `topic ${i}`,
        content: `invented fact number ${i} for the vector migration`,
        confidence: 0.8,
        source: "agent-observation"
      }).id
  );
}

describe("conversion of an older database", () => {
  it("converts valid vectors, drops unusable rows and leaves the memories to the backfill", async () => {
    const dbPath = tempDbPath();
    const ids = createMemories(dbPath, 7, [5]);
    writeLegacyEmbeddings(dbPath, [
      [ids[0]!, JSON.stringify(vectorOf(0))],
      [ids[1]!, JSON.stringify(vectorOf(1))],
      [ids[2]!, "{"],
      [ids[3]!, "[]"],
      [ids[4]!, '[1, "two", 3]'],
      [ids[5]!, JSON.stringify(vectorOf(5))], // soft-deleted memory
      ["ghost-memory", JSON.stringify(vectorOf(9))] // no such memory
    ]);

    const store = new MemoryStore({ dbPath });
    await store.whenVectorsReady();

    const stored = readEmbeddings(dbPath);
    expect([...stored.keys()].sort()).toEqual([ids[0]!, ids[1]!].sort());
    expect(stored.get(ids[0]!)).toEqual(Array.from(Float32Array.from(vectorOf(0))));
    expect(stored.get(ids[1]!)).toEqual(Array.from(Float32Array.from(vectorOf(1))));
    expect(tableNames(dbPath)).not.toContain("memory_embeddings_migration");

    const raw = new DatabaseSync(dbPath);
    expect(
      raw.prepare("SELECT dimensions FROM memory_embeddings WHERE memory_id = ?").get(ids[0]!)
    ).toEqual({ dimensions: 6 });
    expect(
      (raw.prepare("PRAGMA index_list(memory_embeddings)").all() as Array<{ name: string }>).map(
        (i) => i.name
      )
    ).toContain("idx_memory_embeddings_model");
    raw.close();

    // Rows dropped for unusable JSON are found again by the backfill listing.
    const missing = store.listMemoriesMissingEmbeddings(MODEL, [WS], 50).map((m) => m.id);
    expect(missing.sort()).toEqual([ids[2]!, ids[3]!, ids[4]!, ids[6]!].sort());
    store.close();
  });

  it("is idempotent: a converted database opens unchanged", async () => {
    const dbPath = tempDbPath();
    const ids = createMemories(dbPath, 3);
    writeLegacyEmbeddings(
      dbPath,
      ids.map((id, i) => [id, JSON.stringify(vectorOf(i))])
    );
    const first = new MemoryStore({ dbPath });
    await first.whenVectorsReady();
    first.close();
    const afterFirst = readEmbeddings(dbPath);

    const second = new MemoryStore({ dbPath });
    await second.whenVectorsReady();
    second.close();

    expect(readEmbeddings(dbPath)).toEqual(afterFirst);
    expect(afterFirst.size).toBe(3);
  });

  it("restarts from scratch after a crash before the swap", async () => {
    const dbPath = tempDbPath();
    const ids = createMemories(dbPath, 80);
    writeLegacyEmbeddings(
      dbPath,
      ids.map((id, i) => [id, JSON.stringify(vectorOf(i))])
    );

    // The process dies after the first slice: aborting stands in for the crash.
    const raw = new DatabaseSync(dbPath);
    const crash = new AbortController();
    const slice = new CooperativeSlice(0);
    vi.spyOn(slice, "yield").mockImplementation(async () => crash.abort());
    await migrateMemoryEmbeddings(raw, crash.signal, slice);
    expect(memoryEmbeddingsNeedMigration(raw)).toBe(true);
    const oldRows = raw.prepare("SELECT COUNT(*) AS n FROM memory_embeddings").get();
    const staged = raw.prepare("SELECT COUNT(*) AS n FROM memory_embeddings_migration").get() as {
      n: number;
    };
    raw.close();
    expect(oldRows).toEqual({ n: 80 });
    expect(staged.n).toBeGreaterThan(0);
    expect(staged.n).toBeLessThan(80);

    const store = new MemoryStore({ dbPath });
    await store.whenVectorsReady();
    store.close();

    expect(readEmbeddings(dbPath).size).toBe(80);
    expect(tableNames(dbPath)).not.toContain("memory_embeddings_migration");
  });

  it("removes a staging table left beside an already converted table", () => {
    const dbPath = tempDbPath();
    new MemoryStore({ dbPath }).close();
    const raw = new DatabaseSync(dbPath);
    raw.exec("CREATE TABLE memory_embeddings_migration (memory_id TEXT);");
    raw.close();

    new MemoryStore({ dbPath }).close();

    expect(tableNames(dbPath)).not.toContain("memory_embeddings_migration");
  });

  it("converts in time slices that let the event loop run", async () => {
    const dbPath = tempDbPath();
    const ids = createMemories(dbPath, 100);
    writeLegacyEmbeddings(
      dbPath,
      ids.map((id, i) => [id, JSON.stringify(vectorOf(i, 64))])
    );
    const raw = new DatabaseSync(dbPath);
    const slice = new CooperativeSlice(0);
    const yielded = vi.spyOn(slice, "yield");

    await migrateMemoryEmbeddings(raw, new AbortController().signal, slice);

    expect(yielded.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(memoryEmbeddingsNeedMigration(raw)).toBe(false);
    expect(raw.prepare("SELECT COUNT(*) AS n FROM memory_embeddings").get()).toEqual({ n: 100 });
    raw.close();
  });

  it("holds vectors stored during the conversion and applies them after it", async () => {
    const dbPath = tempDbPath();
    const ids = createMemories(dbPath, 40);
    writeLegacyEmbeddings(
      dbPath,
      ids.map((id, i) => [id, JSON.stringify(vectorOf(i))])
    );
    const store = new MemoryStore({ dbPath });

    store.storeEmbedding(ids[0]!, MODEL, [1, 2, 3]);
    const loaded = await store.loadEmbeddingsForWorkspaces(MODEL, [WS]);
    store.close();

    expect(loaded).toHaveLength(40);
    expect(loaded.find((entry) => entry.memoryId === ids[0])?.vector).toEqual([1, 2, 3]);
  });

  it("discards the vectors, not the database, when the conversion cannot finish", async () => {
    const dbPath = tempDbPath();
    const raw = new DatabaseSync(dbPath);
    // No memories table: the swap cannot tell which vectors are still wanted.
    raw.exec(`CREATE TABLE memory_embeddings (
      memory_id TEXT PRIMARY KEY, model TEXT NOT NULL,
      dimensions INTEGER NOT NULL, vector_json TEXT NOT NULL
    );`);
    raw.prepare("INSERT INTO memory_embeddings VALUES ('m1', ?, 2, '[1,2]')").run(MODEL);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    await migrateMemoryEmbeddings(raw, new AbortController().signal);

    expect(memoryEmbeddingsNeedMigration(raw)).toBe(false);
    expect(raw.prepare("SELECT COUNT(*) AS n FROM memory_embeddings").get()).toEqual({ n: 0 });
    expect(logged).toHaveBeenCalledOnce();
    raw.close();
  });
});

describe("retrieval across the conversion", () => {
  /** Axis-aligned vectors: exact in Float32, so scores are comparable bit for bit. */
  const provider: EmbeddingProvider = {
    id: MODEL,
    dimensions: 3,
    isReady: () => true,
    warmup: async () => {},
    embed: async (texts: string[], _kind: EmbeddingKind = "document") =>
      texts.map((text) =>
        text.includes("login") ? [1, 0, 0] : text.includes("css") ? [0, 1, 0] : [0.5, 0.5, 0]
      )
  };

  it("returns the same semantic hits and the same backfill before and after", async () => {
    const dbPath = tempDbPath();
    const before = new MemoryService({ dbPath, embeddingProvider: provider });
    for (const [topic, content] of [
      ["login route", "the login route is /session/new"],
      ["login throttle", "login attempts are throttled per address"],
      ["css layout", "the css grid lives in layout.css"],
      ["release notes", "notes are written on Fridays"]
    ] as const) {
      before.create({
        workspaceHash: WS,
        sessionId: "migration-session",
        category: "fact",
        topic,
        content,
        confidence: 0.9
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
    const search = async (svc: MemoryService) => {
      const scores = await svc.embeddings.semanticSearch("login", [WS]);
      return [...scores].map(([id, score]) => [svc.getById(id)?.topic, score]).sort();
    };
    const expected = await search(before);
    expect(expected.length).toBeGreaterThanOrEqual(2);
    before.getStore().close();
    const stored = readEmbeddings(dbPath);

    writeLegacyEmbeddings(
      dbPath,
      [...stored].map(([id, vector]) => [id, JSON.stringify(vector)])
    );
    const after = new MemoryService({ dbPath, embeddingProvider: provider });

    expect(await search(after)).toEqual(expected);
    expect(await after.embeddings.backfillMissing([WS])).toBe(0);
    after.getStore().close();
  });
});
