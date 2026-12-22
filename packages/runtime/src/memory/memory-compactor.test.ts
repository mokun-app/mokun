/**
 * Compaction tests — groups of near-duplicates, checked against hand-computed
 * Jaccard values and against a literal transcription of the pairwise rule.
 */

import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";

import { MemoryCompactor } from "./memory-compactor.js";
import { MemoryStore } from "./memory-store.js";
import type { MemoryCategory, MemoryRecord } from "./types.js";
import { lexicalOverlap } from "../utils/text-segmentation.js";

const WS = "compactor-test-ws";

interface Row {
  category?: MemoryCategory;
  topic: string;
  content: string;
  confidence: number;
}

function seed(rows: Row[]): { store: MemoryStore; ids: string[] } {
  const store = new MemoryStore({ dbPath: join(makeTempDirSync("mokun-compactor-"), "memory.db") });
  const ids: string[] = [];
  const base = Date.now() - 1_000_000;
  rows.forEach((row, index) => {
    const record = store.create({
      workspaceHash: WS,
      sessionId: "compactor-test-session",
      category: row.category ?? "convention",
      topic: row.topic,
      content: row.content,
      confidence: row.confidence,
      source: "agent-observation",
      createdAt: base + index * 1000
    });
    ids.push(record.id);
  });
  return { store, ids };
}

function liveTopics(store: MemoryStore): string[] {
  return store
    .getAllForWorkspace(WS)
    .map((record) => record.topic)
    .sort();
}

describe("MemoryCompactor groups", () => {
  it("folds copies into the strongest record by content overlap or by topic plus content", async () => {
    // Jaccard of the lower-cased word sets (hand-checked):
    //  naming / naming rule    7 of 9 words shared      0.78 >= 0.6        same fact
    //  naming / naming-local   4 shared, 8 in union     0.50, topic equal  same fact (topic route)
    //  naming / style          0.50 content, topics disjoint               different
    //  package manager / pm 2  5 shared, 8 in union     0.625 >= 0.6       same fact
    const { store, ids } = seed([
      {
        topic: "naming",
        content: "Always use camelCase for variables and functions",
        confidence: 0.9
      },
      {
        topic: "naming rule",
        content: "Always use camelCase for variables and functions in code",
        confidence: 0.8
      },
      { topic: "package manager", content: "Prefer pnpm over npm for installs", confidence: 0.7 },
      {
        topic: "package manager 2",
        content: "Use pnpm over npm for package installs",
        confidence: 0.6
      },
      { topic: "naming", content: "Use camelCase for local variables", confidence: 0.5 },
      { topic: "style", content: "Use camelCase for local variables", confidence: 0.4 }
    ]);

    const result = await new MemoryCompactor(store).compactWorkspace(WS);

    expect(result.mergedCount).toBe(3);
    expect(result.categoriesProcessed).toEqual(["convention"]);
    expect(liveTopics(store)).toEqual(["naming", "package manager", "style"]);
    const survivors = store.getAllForWorkspace(WS);
    expect(survivors.find((r) => r.topic === "naming")?.id).toBe(ids[0]);
    // A copy is removed, not kept as an earlier version of the leader; it still names it.
    expect(store.getById(ids[1]!)).toMatchObject({ state: "deleted", supersedes: ids[0] });
    expect(store.getById(ids[3]!)?.state).toBe("deleted");
    expect(store.replacedBy(ids[0]!, 10)).toEqual([]);
  });

  it("never merges across categories", async () => {
    const same = "Always use camelCase for variables and functions";
    const { store } = seed([
      { category: "convention", topic: "naming", content: same, confidence: 0.9 },
      { category: "convention", topic: "naming copy", content: same, confidence: 0.8 },
      { category: "fact", topic: "naming", content: same, confidence: 0.9 },
      {
        category: "fact",
        topic: "database",
        content: "Postgres 16 runs on port 5433",
        confidence: 0.9
      }
    ]);

    const result = await new MemoryCompactor(store).compactWorkspace(WS);

    expect(result.mergedCount).toBe(1);
    expect(store.getAllForWorkspace(WS).filter((r) => r.category === "fact")).toHaveLength(2);
  });

  it("honours a configured similarity threshold", async () => {
    const rows: Row[] = [
      {
        topic: "naming",
        content: "Always use camelCase for variables and functions",
        confidence: 0.9
      },
      {
        topic: "other",
        content: "Always use camelCase for variables and functions in code",
        confidence: 0.8
      }
    ];
    const strict = seed(rows);
    expect(
      (await new MemoryCompactor(strict.store, { similarityThreshold: 0.9 }).compactWorkspace(WS))
        .mergedCount
    ).toBe(0);
    const loose = seed(rows);
    expect(
      (await new MemoryCompactor(loose.store, { similarityThreshold: 0.7 }).compactWorkspace(WS))
        .mergedCount
    ).toBe(1);
  });
});

/** The pairwise rule exactly as written, on the strings, without any precomputation. */
function referenceSurvivors(records: MemoryRecord[], threshold: number): Set<string> {
  const related = (a: MemoryRecord, b: MemoryRecord): boolean => {
    if (a.category !== b.category) return false;
    const content = lexicalOverlap(a.content, b.content);
    if (content >= threshold) return true;
    return lexicalOverlap(a.topic, b.topic) >= 0.8 && content >= 0.4;
  };
  const sorted = [...records].sort((a, b) =>
    b.confidence !== a.confidence ? b.confidence - a.confidence : b.createdAt - a.createdAt
  );
  const visited = new Set<string>();
  const leaders = new Set<string>();
  for (const memory of sorted) {
    if (visited.has(memory.id)) continue;
    visited.add(memory.id);
    leaders.add(memory.id);
    for (const other of sorted) {
      if (!visited.has(other.id) && related(memory, other)) visited.add(other.id);
    }
  }
  return leaders;
}

describe("MemoryCompactor equivalence", () => {
  it("keeps exactly the leaders of the unprecomputed pairwise rule on mixed-script text", async () => {
    const sentences = [
      "Wir nutzen Postgres für die Benutzerverwaltung und Übersetzungen",
      "ユーザーは認証フローにOAuthを使う",
      "用户喜欢深色模式并且使用 pnpm",
      "Deploy 🚀 on Friday 🚀 is banned 🙅",
      "Always use camelCase for variables and functions",
      "Die Tests laufen mit Vitest und nicht mit Jest"
    ];
    const tails = ["", " heute", " in Produktion", " です", " nicht", " 🙂", " und mehr Text dazu"];
    const rows: Row[] = [];
    let state = 7;
    const next = (limit: number): number => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state % limit;
    };
    for (let i = 0; i < 60; i++) {
      const sentence = sentences[next(sentences.length)]!;
      const content = `${sentence}${tails[next(tails.length)]}${tails[next(tails.length)]}`;
      rows.push({
        category: i % 3 === 0 ? "fact" : "convention",
        topic: ["naming", "stack", "naming", "ci"][next(4)]!,
        content,
        confidence: 0.5 + next(5) / 10
      });
    }
    const { store } = seed(rows);
    const before = store.getAllForWorkspace(WS);
    const expected = referenceSurvivors(before, 0.6);

    await new MemoryCompactor(store).compactWorkspace(WS);

    const after = new Set(store.getAllForWorkspace(WS).map((record) => record.id));
    expect(after).toEqual(expected);
    // Both outcomes occur, so the comparison is not vacuous.
    expect(after.size).toBeGreaterThan(5);
    expect(after.size).toBeLessThan(before.length - 5);
  });
});
