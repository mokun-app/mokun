import { describe, expect, it } from "vitest";

import { memoryRecallRows } from "./memory-recall-rows.js";
import { MEMORY_RECALL_WORKSPACES } from "./packs-memory-recall.js";

const rows = memoryRecallRows();

function stats(gate: string, ho: boolean, kind?: string) {
  const inSplit = rows.filter(
    (row) => row.gate === gate && row.ho === ho && (!kind || row.text.startsWith(`${kind}:`))
  );
  return {
    n: inSplit.length,
    hits: inSplit.filter((row) => row.fired).length / inSplit.length,
    mrr: inSplit.reduce((sum, row) => sum + row.score, 0) / inSplit.length
  };
}

describe("memory-recall pack", () => {
  it("holds at least 60 memories, 40 tune and 20 held-out questions, each with a known answer", () => {
    const queries = MEMORY_RECALL_WORKSPACES.flatMap((workspace) => workspace.queries);
    expect(
      MEMORY_RECALL_WORKSPACES.flatMap((workspace) => workspace.memories).length
    ).toBeGreaterThanOrEqual(60);
    expect(queries.filter((query) => !query.ho).length).toBeGreaterThanOrEqual(40);
    expect(queries.filter((query) => query.ho).length).toBeGreaterThanOrEqual(20);
    for (const workspace of MEMORY_RECALL_WORKSPACES) {
      const topics = new Set(workspace.memories.map((memory) => memory.topic));
      expect(topics.size).toBe(workspace.memories.length);
      for (const query of workspace.queries) {
        for (const topic of query.relevant) expect(topics.has(topic), query.text).toBe(true);
      }
    }
  });

  it("keeps held-out answers out of every tune question's answers", () => {
    for (const workspace of MEMORY_RECALL_WORKSPACES) {
      const tune = new Set(workspace.queries.filter((q) => !q.ho).flatMap((q) => q.relevant));
      for (const query of workspace.queries.filter((q) => q.ho)) {
        for (const topic of query.relevant) expect(tune.has(topic), query.text).toBe(false);
      }
    }
  });

  it("spans several workspaces, categories, ages and confidences", () => {
    const memories = MEMORY_RECALL_WORKSPACES.flatMap((workspace) => workspace.memories);
    expect(new Set(memories.map((memory) => memory.category)).size).toBeGreaterThanOrEqual(5);
    expect(Math.min(...memories.map((memory) => memory.ageDays))).toBeLessThan(10);
    expect(Math.max(...memories.map((memory) => memory.ageDays))).toBeGreaterThan(300);
    expect(Math.min(...memories.map((memory) => memory.confidence))).toBeLessThanOrEqual(0.5);
    expect(Math.max(...memories.map((memory) => memory.confidence))).toBe(1);
  });
});

describe("memory-recall blend", () => {
  it("keeps the recorded quality of the store search on tune and held-out", () => {
    // Recorded: tune 40/44 hits, MRR 0.79; held-out 19/20 hits, MRR 0.88.
    const tune = stats("memory-recall:search", false);
    const heldOut = stats("memory-recall:search", true);
    expect(tune.hits).toBeGreaterThanOrEqual(0.9);
    expect(heldOut.hits).toBeGreaterThanOrEqual(0.9);
    expect(tune.mrr).toBeGreaterThanOrEqual(0.75);
    expect(heldOut.mrr).toBeGreaterThanOrEqual(0.8);
  });

  it("keeps the recorded quality of the recall tool on tune and held-out", () => {
    // Recorded: tune MRR 0.83, held-out 0.93.
    expect(stats("memory-recall:tool", false).mrr).toBeGreaterThanOrEqual(0.79);
    expect(stats("memory-recall:tool", true).mrr).toBeGreaterThanOrEqual(0.88);
  });

  it("finds the newer of two memories and the old answer among fresher near-misses", () => {
    for (const ho of [false, true]) {
      expect(stats("memory-recall:search", ho, "pair").hits).toBeGreaterThanOrEqual(0.75);
      expect(stats("memory-recall:search", ho, "stale").hits).toBeGreaterThanOrEqual(0.9);
    }
    expect(stats("memory-recall:search", false, "pair").mrr).toBeGreaterThanOrEqual(0.85);
    expect(stats("memory-recall:search", false, "stale").mrr).toBeGreaterThanOrEqual(0.5);
  });
});
