import { DatabaseSync } from "node:sqlite";

import { afterEach, describe, expect, it, vi } from "vitest";

import { CooperativeSlice } from "../utils/cooperative-slice.js";
import { initializeProjectKnowledgeSchema } from "./project-knowledge-schema.js";
import { BoundedTopK, KnowledgeVectorCache } from "./project-knowledge-vector-cache.js";
import { encodeVector } from "../embeddings/vector-codec.js";

/** Seeded generator so the random cases replay. */
function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** Full-sort cosine over every vector — the definition the cache must reproduce. */
function referenceTop(
  entries: ReadonlyArray<{ id: number; vector: number[] }>,
  query: number[],
  limit: number
): Array<{ id: number; score: number }> {
  const queryNorm = Math.sqrt(query.reduce((sum, v) => sum + v * v, 0));
  if (queryNorm === 0) return [];
  const scored: Array<{ id: number; score: number }> = [];
  for (const entry of entries) {
    const vector = Float32Array.from(entry.vector);
    let norm = 0;
    for (const v of vector) norm += v * v;
    norm = Math.sqrt(norm);
    if (norm === 0) continue;
    const len = Math.min(vector.length, query.length);
    let dot = 0;
    for (let i = 0; i < len; i++) dot += vector[i]! * query[i]!;
    scored.push({ id: entry.id, score: dot / (norm * queryNorm) });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
}

describe("BoundedTopK", () => {
  it("keeps the best entries, ties to the lower index", () => {
    const top = new BoundedTopK(3);
    [0.5, 0.9, 0.5, 0.5, 0.1, 0.9].forEach((score, index) => top.offer(score, index));
    expect(top.drain()).toEqual([
      { index: 1, score: 0.9 },
      { index: 5, score: 0.9 },
      { index: 0, score: 0.5 }
    ]);
  });

  it("holds nothing at capacity zero", () => {
    const top = new BoundedTopK(0);
    top.offer(1, 0);
    expect(top.drain()).toEqual([]);
  });
});

describe("KnowledgeVectorCache", () => {
  const dbs: DatabaseSync[] = [];
  afterEach(() => {
    vi.restoreAllMocks();
    for (const db of dbs.splice(0)) db.close();
  });

  function openDb(): DatabaseSync {
    const db = new DatabaseSync(":memory:");
    dbs.push(db);
    initializeProjectKnowledgeSchema(db);
    db.prepare(
      `INSERT INTO project_knowledge_files (id, path, label, source_kind, size_bytes, mtime_ms, content_hash, indexed_at)
       VALUES ('f', '/f.md', 'f', 'document', 1, 1, 'h', 1)`
    ).run();
    return db;
  }

  function addChunk(db: DatabaseSync, vector: number[] | Uint8Array, model = "m"): number {
    const id = Number(
      db
        .prepare(
          `INSERT INTO project_knowledge_chunks (file_id, path, title, chunk_index, text, token_estimate, indexed_at)
           VALUES ('f', '/f.md', 't', 0, 'x', 1, 1)`
        )
        .run().lastInsertRowid
    );
    const blob = vector instanceof Uint8Array ? vector : encodeVector(vector);
    db.prepare(
      "INSERT INTO project_knowledge_embeddings (chunk_id, model, dimensions, vector) VALUES (?, ?, ?, ?)"
    ).run(id, model, 3, blob);
    return id;
  }

  function randomVector(next: () => number, dims: number): number[] {
    return Array.from({ length: dims }, () => Math.round((next() * 2 - 1) * 4) / 4);
  }

  it("matches a full sort over random vectors, with ties and mixed lengths", async () => {
    const next = rng(7);
    const db = openDb();
    const entries: Array<{ id: number; vector: number[] }> = [];
    for (let i = 0; i < 300; i++) {
      const dims = i % 17 === 0 ? 3 : 6;
      const vector = i % 23 === 0 ? new Array<number>(dims).fill(0) : randomVector(next, dims);
      entries.push({ id: addChunk(db, vector), vector });
      if (i % 11 === 0) entries.push({ id: addChunk(db, vector), vector });
    }
    const cache = new KnowledgeVectorCache(db);
    for (const limit of [1, 5, 40, 1000]) {
      const query = randomVector(next, 6);
      expect(await cache.topIds("m", Float32Array.from(query), limit)).toEqual(
        referenceTop(entries, query, limit)
      );
    }
  });

  it("follows deletes and additions without reparsing unchanged vectors", async () => {
    const next = rng(11);
    const db = openDb();
    const entries = new Map<number, number[]>();
    const add = (vector = randomVector(next, 4)) => entries.set(addChunk(db, vector), vector);
    for (let i = 0; i < 60; i++) add();
    const cache = new KnowledgeVectorCache(db);
    const query = randomVector(next, 4);
    const expected = (limit: number) =>
      referenceTop(
        [...entries].map(([id, vector]) => ({ id, vector })),
        query,
        limit
      );
    expect(await cache.topIds("m", Float32Array.from(query), 10)).toEqual(expected(10));

    // A re-index: old rows cascade away, new chunks get fresh ids and vectors.
    const removed = [...entries.keys()].slice(-5).concat([...entries.keys()].slice(0, 3));
    for (const id of removed) {
      db.prepare("DELETE FROM project_knowledge_chunks WHERE id = ?").run(id);
      entries.delete(id);
    }
    for (let i = 0; i < 8; i++) add();
    expect(await cache.topIds("m", Float32Array.from(query), 10)).toEqual(expected(10));

    // A cached vector is not read again: rewriting its stored bytes changes nothing.
    const [cachedId] = [...entries.keys()];
    db.prepare("UPDATE project_knowledge_embeddings SET vector = ? WHERE chunk_id = ?").run(
      encodeVector([0, 0, 0, 1]),
      cachedId!
    );
    add();
    expect(await cache.topIds("m", Float32Array.from(query), 10)).toEqual(expected(10));
  });

  it("notices a swapped row even when count and highest rowid stay the same", async () => {
    const db = openDb();
    const keep = addChunk(db, [1, 0, 0]);
    const last = addChunk(db, [0, 1, 0]);
    const cache = new KnowledgeVectorCache(db);
    expect((await cache.topIds("m", Float32Array.from([0, 1, 0]), 2)).map((hit) => hit.id)).toEqual(
      [last, keep]
    );

    db.prepare("DELETE FROM project_knowledge_chunks WHERE id = ?").run(last);
    const swapped = addChunk(db, [0, 0, 1]);
    expect((await cache.topIds("m", Float32Array.from([0, 0, 1]), 2)).map((hit) => hit.id)).toEqual(
      [swapped, keep]
    );
  });

  it("keeps models apart and skips undecodable vectors once", async () => {
    const db = openDb();
    const good = addChunk(db, [1, 0, 0]);
    addChunk(db, new Uint8Array(7));
    addChunk(db, [0, 1, 0], "other");
    const cache = new KnowledgeVectorCache(db);
    expect((await cache.topIds("m", Float32Array.from([1, 0, 0]), 5)).map((hit) => hit.id)).toEqual(
      [good]
    );
    expect(await cache.topIds("other", Float32Array.from([0, 1, 0]), 5)).toHaveLength(1);
    expect((await cache.topIds("m", Float32Array.from([1, 0, 0]), 5)).map((hit) => hit.id)).toEqual(
      [good]
    );
    expect(await cache.topIds("m", Float32Array.from([0, 0, 0]), 5)).toEqual([]);
  });

  /** Every clock read costs 6 ms, so a slice is used up after a few dozen steps. */
  function slowClock(): void {
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => (now += 6));
  }

  function sqlLog(db: DatabaseSync): string[] {
    const log: string[] = [];
    const real = db.prepare.bind(db);
    vi.spyOn(db, "prepare").mockImplementation((sql: string) => {
      log.push(sql);
      return real(sql);
    });
    return log;
  }

  it("scores in slices and pages the load without changing the ranking", async () => {
    const next = rng(5);
    const db = openDb();
    const entries: Array<{ id: number; vector: number[] }> = [];
    for (let i = 0; i < 700; i++) {
      const vector = randomVector(next, 8);
      entries.push({ id: addChunk(db, vector), vector });
    }
    slowClock();
    const yields = vi.spyOn(CooperativeSlice.prototype, "yield");
    const cache = new KnowledgeVectorCache(db);
    const query = randomVector(next, 8);
    expect(await cache.topIds("m", Float32Array.from(query), 25)).toEqual(
      referenceTop(entries, query, 25)
    );
    // Six load pages and 700 scored rows span several slices.
    expect(yields.mock.calls.length).toBeGreaterThan(4);
  });

  it("reads only the new rows after an addition and walks ids only after a deletion", async () => {
    const next = rng(21);
    const db = openDb();
    const ids = Array.from({ length: 40 }, () => addChunk(db, randomVector(next, 4)));
    const cache = new KnowledgeVectorCache(db);
    await cache.topIds("m", Float32Array.from([1, 0, 0, 0]), 5);

    const log = sqlLog(db);
    const added = addChunk(db, [1, 0, 0, 0]);
    expect((await cache.topIds("m", Float32Array.from([1, 0, 0, 0]), 3))[0]).toMatchObject({
      id: added
    });
    expect(log.some((sql) => sql.includes("+model"))).toBe(false);

    // Three rows leave and three arrive: the counts match, the held rows do not.
    db.prepare("DELETE FROM project_knowledge_chunks WHERE id IN (?, ?, ?)").run(
      ids[3]!,
      ids[10]!,
      ids[20]!
    );
    for (let i = 0; i < 3; i++) addChunk(db, randomVector(next, 4));
    const hits = await cache.topIds("m", Float32Array.from([1, 1, 1, 1]), 100);
    expect(log.some((sql) => sql.includes("+model"))).toBe(true);
    expect(hits).toHaveLength(41);
    expect(hits.map((hit) => hit.id)).not.toContain(ids[10]!);
    expect(new Set(hits.map((hit) => hit.id)).size).toBe(hits.length);
  });

  it("returns nothing from a search that a clear voided and loads again afterwards", async () => {
    const next = rng(3);
    const db = openDb();
    for (let i = 0; i < 400; i++) addChunk(db, randomVector(next, 4));
    slowClock();
    const cache = new KnowledgeVectorCache(db);
    let cleared = false;
    const realYield = CooperativeSlice.prototype.yield;
    vi.spyOn(CooperativeSlice.prototype, "yield").mockImplementation(async function (
      this: CooperativeSlice
    ) {
      if (!cleared) {
        cleared = true;
        db.exec("DELETE FROM project_knowledge_chunks; DELETE FROM sqlite_sequence");
        cache.clear();
      }
      await realYield.call(this);
    });
    expect(await cache.topIds("m", Float32Array.from([1, 0, 0, 0]), 5)).toEqual([]);

    // Ids start over after the table was emptied: nothing of the old rows may linger.
    const first = addChunk(db, [0, 1, 0, 0]);
    expect(first).toBe(1);
    expect(await cache.topIds("m", Float32Array.from([0, 1, 0, 0]), 5)).toEqual([
      { id: first, score: 1 }
    ]);
  });

  it("answers searches that overlap a write without duplicate ids", async () => {
    const next = rng(8);
    const db = openDb();
    for (let i = 0; i < 300; i++) addChunk(db, randomVector(next, 4));
    slowClock();
    const cache = new KnowledgeVectorCache(db);
    let wrote = false;
    const realYield = CooperativeSlice.prototype.yield;
    vi.spyOn(CooperativeSlice.prototype, "yield").mockImplementation(async function (
      this: CooperativeSlice
    ) {
      if (!wrote) {
        wrote = true;
        addChunk(db, [1, 0, 0, 0]);
      }
      await realYield.call(this);
    });
    const [one, two] = await Promise.all([
      cache.topIds("m", Float32Array.from([1, 0, 0, 0]), 400),
      cache.topIds("m", Float32Array.from([0, 1, 0, 0]), 400)
    ]);
    for (const hits of [one, two]) {
      expect(new Set(hits.map((hit) => hit.id)).size).toBe(hits.length);
    }
    const after = await cache.topIds("m", Float32Array.from([1, 0, 0, 0]), 400);
    expect(after).toHaveLength(301);
    expect(new Set(after.map((hit) => hit.id)).size).toBe(301);
  });
});
