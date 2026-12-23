/**
 * Compaction tests — only true copies are folded, and no background pass
 * retires a memory a person wrote.
 */

import { describe, expect, it, vi } from "vitest";
import { join } from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";

import { MemoryCompactor } from "./memory-compactor.js";
import { MemoryStore } from "./memory-store.js";
import { MemoryService } from "./memory-service.js";
import type { MemoryCategory, MemorySource } from "./types.js";

const WS = "compactor-test-ws";

interface Row {
  category?: MemoryCategory;
  topic: string;
  content: string;
  confidence: number;
  source?: MemorySource;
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
      source: row.source ?? "agent-observation",
      createdAt: base + index * 1000
    });
    ids.push(record.id);
  });
  return { store, ids };
}

describe("MemoryCompactor", () => {
  it("folds true copies into the strongest record", async () => {
    const { store, ids } = seed([
      { topic: "Naming", content: "Use camelCase for variables.", confidence: 0.9 },
      { topic: "naming", content: "use  camelCase for\nvariables", confidence: 0.8 },
      { topic: "naming", content: "USE camelCase for variables!", confidence: 0.7 }
    ]);

    const result = await new MemoryCompactor(store).compactWorkspace(WS);

    expect(result).toEqual({ mergedCount: 2, categoriesProcessed: ["convention"] });
    expect(store.getAllForWorkspace(WS).map((r) => r.id)).toEqual([ids[0]]);
    // A copy is removed, not kept as an earlier version of the leader; it still names it.
    expect(store.getById(ids[1]!)).toMatchObject({ state: "deleted", supersedes: ids[0] });
    expect(store.replacedBy(ids[0]!, 10)).toEqual([]);
  });

  it("keeps records whose words, symbols, topic or category differ", async () => {
    const { store } = seed([
      { topic: "alerts", content: "Page the team when load > 5", confidence: 0.9 },
      { topic: "alerts", content: "Page the team when load < 5", confidence: 0.8 },
      { topic: "staging", content: "Runs on host alpha", confidence: 0.9 },
      { topic: "production", content: "Runs on host alpha", confidence: 0.8 },
      { category: "fact", topic: "staging", content: "Runs on host alpha", confidence: 0.7 }
    ]);

    const result = await new MemoryCompactor(store).compactWorkspace(WS);

    expect(result.mergedCount).toBe(0);
    expect(store.getAllForWorkspace(WS)).toHaveLength(5);
  });

  it("folds a model copy into the hand-written record, whatever its confidence", async () => {
    const { store, ids } = seed([
      { topic: "editor", content: "Uses Zed", confidence: 0.9 },
      { topic: "editor", content: "Uses Zed", confidence: 0.6, source: "manual" }
    ]);

    await new MemoryCompactor(store).compactWorkspace(WS);

    expect(store.getAllForWorkspace(WS).map((r) => r.id)).toEqual([ids[1]]);
  });
});

describe("memory maintenance", () => {
  function makeService(): MemoryService {
    const service = new MemoryService({
      dbPath: join(makeTempDirSync("mokun-compactor-"), "memory.db")
    });
    service.embeddings.setEnabled(false);
    return service;
  }

  const contents = (service: MemoryService): string[] =>
    service
      .list({ workspaceHash: WS, minConfidence: 0 })
      .results.map((r) => r.content)
      .sort();

  const NEAR_DUPLICATES = [
    ["staging database", "The staging database runs on host alpha port 5432"],
    ["production database", "The production database runs on host bravo port 5432"],
    ["tests", "Run the frontend tests with npm run test before every commit"],
    ["tests", "Run the backend tests with npm run test before every commit"]
  ] as const;

  it("keeps hand-written near-duplicates and hand-written copies", async () => {
    const service = makeService();
    const written = [...NEAR_DUPLICATES, NEAR_DUPLICATES[0]];
    for (const [topic, content] of written) {
      service.createByHand({
        workspaceHash: WS,
        sessionId: "hand",
        category: "fact",
        topic,
        content
      });
    }

    const result = await service.runMaintenance(WS);

    expect(result.compactedMerges).toBe(0);
    expect(contents(service)).toEqual(written.map(([, content]) => content).sort());
  });

  it("keeps model-written near-duplicates that differ in one word", async () => {
    const service = makeService();
    for (const [topic, content] of NEAR_DUPLICATES) {
      service.getStore().create({
        workspaceHash: WS,
        sessionId: "s",
        category: "fact",
        topic,
        content,
        source: "agent-observation"
      });
    }

    await service.runMaintenance(WS);

    expect(contents(service)).toEqual(NEAR_DUPLICATES.map(([, content]) => content).sort());
  });

  it("demotes a stale low-confidence record only when no person wrote it", async () => {
    const service = makeService();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() - 400 * 24 * 60 * 60 * 1000);
    for (const source of ["user", "manual", "agent-observation"] as const) {
      service.getStore().create({
        workspaceHash: WS,
        sessionId: "s",
        category: "fact",
        topic: source,
        content: `Noted by ${source}`,
        confidence: 0.4,
        source
      });
    }
    vi.useRealTimers();

    const result = await service.runMaintenance(WS);

    expect(result.staleDemoted).toBe(1);
    expect(contents(service)).toEqual(["Noted by manual", "Noted by user"]);
  });
});
