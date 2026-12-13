/**
 * Paged cold load of the memory vectors: same set as one full read, event loop
 * released between pages, and no stale entry cached when a vector is stored
 * while the load runs.
 */

import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { decodeVector } from "../embeddings/vector-codec.js";
import { CooperativeSlice } from "../utils/cooperative-slice.js";
import { MemoryStore } from "./memory-store.js";
import { loadLiveVectors } from "./memory-store-vector-load.js";

const WS = "vector-load-ws";
const OTHER_WS = "vector-load-other-ws";
const SESSION = "vector-load-session";
const MODEL = "model-a";

let dbPath: string;
let store: MemoryStore;

beforeEach(() => {
  dbPath = join(makeTempDirSync("mokun-vector-load-"), "memory.db");
  store = new MemoryStore({ dbPath });
});

afterEach(() => {
  store.close();
});

function fact(index: number, workspaceHash = WS): string {
  return store.create({
    workspaceHash,
    sessionId: SESSION,
    category: "fact",
    topic: `topic ${index}`,
    content: `fact number ${index} of the vector load fixture`,
    confidence: 0.6,
    source: "agent-observation"
  }).id;
}

function vectorOf(index: number, dimensions: number): number[] {
  return Array.from({ length: dimensions }, (_, j) => Math.sin(index * 31 + j));
}

/** Reference: one unpaged read of every matching row, decoded. */
function fullRead(model: string, workspaceHash: string): Array<[string, number[]]> {
  const db = new DatabaseSync(dbPath);
  try {
    const rows = db
      .prepare(
        `SELECT e.memory_id, e.vector FROM memory_embeddings e
         JOIN memories m ON m.id = e.memory_id
         WHERE e.model = ? AND m.workspace_hash = ? AND m.state = 'live'`
      )
      .all(model, workspaceHash) as Array<{ memory_id: string; vector: Uint8Array }>;
    const out: Array<[string, number[]]> = [];
    for (const row of rows) {
      const vector = decodeVector(row.vector);
      if (vector) out.push([row.memory_id, Array.from(vector)]);
    }
    return out.sort(([a], [b]) => a.localeCompare(b));
  } finally {
    db.close();
  }
}

describe("loadEmbeddingsForWorkspaces (paged cold load)", () => {
  it("returns exactly the live vectors of the model and workspaces across several pages", async () => {
    const ids = Array.from({ length: 300 }, (_, i) => fact(i));
    ids.forEach((id, i) => store.storeEmbedding(id, MODEL, vectorOf(i, 4)));
    const otherModel = fact(300);
    store.storeEmbedding(otherModel, "model-b", [1, 2, 3, 4]);
    const foreign = fact(301, OTHER_WS);
    store.storeEmbedding(foreign, MODEL, [4, 3, 2, 1]);
    const deleted = fact(302);
    store.storeEmbedding(deleted, MODEL, [1, 1, 1, 1]);
    store.softDelete(deleted);
    const empty = fact(303); // an empty vector stores no row
    store.storeEmbedding(empty, MODEL, []);
    const corrupt = fact(304);
    store.storeEmbedding(corrupt, MODEL, [5, 5, 5, 5]);
    const raw = new DatabaseSync(dbPath);
    raw
      .prepare("UPDATE memory_embeddings SET vector = ? WHERE memory_id = ?")
      .run(new Uint8Array(7), corrupt);
    raw.close();

    const loaded = await store.loadEmbeddingsForWorkspaces(MODEL, [WS]);

    const expected = fullRead(MODEL, WS);
    expect(expected).toHaveLength(300);
    expect(
      loaded
        .map((e) => [e.memoryId, e.vector])
        .sort(([a], [b]) => String(a).localeCompare(String(b)))
    ).toEqual(expected);
  });

  it("yields the event loop between pages of a large cold load", async () => {
    for (let i = 0; i < 100; i++) store.storeEmbedding(fact(i), MODEL, vectorOf(i, 768));
    const slice = new CooperativeSlice(0);
    const yielded = vi.spyOn(slice, "yield");
    const db = new DatabaseSync(dbPath);

    const loaded = await loadLiveVectors(db, MODEL, [WS], slice);
    db.close();

    expect(loaded.size).toBe(100);
    expect(yielded.mock.calls.length).toBeGreaterThanOrEqual(3);
  });

  it("does not cache a load that raced a stored vector", async () => {
    const ids = Array.from({ length: 400 }, (_, i) => fact(i));
    ids.forEach((id, i) => store.storeEmbedding(id, MODEL, vectorOf(i, 768)));

    const cold = store.loadEmbeddingsForWorkspaces(MODEL, [WS]); // reads the first page, then yields
    const replacement = Array.from({ length: 768 }, () => 9);
    store.storeEmbedding(ids[0]!, MODEL, replacement);
    await cold;

    const again = await store.loadEmbeddingsForWorkspaces(MODEL, [WS]);
    expect(again.find((e) => e.memoryId === ids[0])?.vector).toEqual(replacement);
    expect(again).toHaveLength(400);
  });

  it("shares one load between concurrent cold callers", async () => {
    for (let i = 0; i < 200; i++) store.storeEmbedding(fact(i), MODEL, vectorOf(i, 16));

    const [a, b] = await Promise.all([
      store.loadEmbeddingsForWorkspaces(MODEL, [WS]),
      store.loadEmbeddingsForWorkspaces(MODEL, [WS])
    ]);

    expect(a).toHaveLength(200);
    expect(b).toEqual(a);
  });
});
