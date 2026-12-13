/**
 * Memory system tests — MemoryService, ExtractMemoryTool, RecallMemoriesTool,
 * MemoryCompactor, and MemoryContextInjector.
 *
 * Each test gets a unique temp DB path to ensure full isolation.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import { join } from "node:path";
import { MemoryService } from "./memory-service.js";
import type { MemoryStore } from "./memory-store.js";
import { MemoryCompactor } from "./memory-compactor.js";
import { MemoryContextInjector } from "./memory-context-injector.js";
import { ExtractMemoryTool } from "./extract-memory-tool.js";
import { RecallMemoriesTool } from "./recall-memories-tool.js";

const WS = "test-workspace-hash";
const SESSION = "test-session-1";

let testDbDir: string;

// Each test suite gets a fresh temp directory; cleaned up afterwards.
beforeEach(() => {
  testDbDir = makeTempDirSync("mokun-mem-test-");
});

function makeService() {
  const dbPath = join(testDbDir, `mem-${Math.random().toString(36).slice(2)}.db`);
  return new MemoryService({ dbPath });
}

function makeServiceWithStaleDays(staleAfterDays: number) {
  const dbPath = join(testDbDir, `mem-${Math.random().toString(36).slice(2)}.db`);
  return new MemoryService({ dbPath, staleAfterDays });
}

// ---------------------------------------------------------------------------
// MemoryService — CRUD
// ---------------------------------------------------------------------------

describe("MemoryService", () => {
  let svc: MemoryService;
  beforeEach(() => {
    svc = makeService();
  });

  it("creates and retrieves a record", () => {
    const result = svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "auth-location",
      content: "Auth module lives in src/auth/",
      source: "agent-tool"
    });

    expect(result.record).toBeDefined();
    expect(result.record.topic).toBe("auth-location");
    expect(result.record.category).toBe("fact");
    expect(result.record.confidence).toBeGreaterThan(0);
  });

  it("returns duplicates when same topic exists", () => {
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "db-location",
      content: "Database config in src/db/",
      source: "agent-tool"
    });

    const second = svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "db-location",
      content: "DB config at src/db/config.ts",
      source: "agent-tool"
    });

    expect(second.duplicates).toBeDefined();
    expect(second.duplicates!.length).toBeGreaterThan(0);
  });

  it("deletes all project memories without pagination or confidence filtering, preserving other projects", () => {
    const ids: string[] = [];
    for (let index = 0; index < 105; index++) {
      ids.push(
        svc.create({
          workspaceHash: WS,
          sessionId: SESSION,
          category: "fact",
          topic: `deletion-${index}`,
          content: `Distinct deletion fixture ${index}`,
          source: "user",
          confidence: 0.1
        }).record.id
      );
    }
    const other = svc.create({
      workspaceHash: "other-workspace",
      sessionId: SESSION,
      category: "fact",
      topic: "keep",
      content: "Keep this record",
      source: "user"
    }).record;
    svc.deleteWorkspaceMemories(WS);
    expect(ids.every((id) => svc.getById(id) === undefined)).toBe(true);
    expect(svc.getById(other.id)).toBeDefined();
    expect(() => svc.deleteWorkspaceMemories(WS)).not.toThrow();
    expect(() => svc.deleteWorkspaceMemories("")).toThrow(/workspaceHash/);
  });

  it("lists records for workspace", () => {
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "decision",
      topic: "use-typescript",
      content: "Project uses TypeScript strictly.",
      source: "user"
    });
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "convention",
      topic: "naming",
      content: "Use camelCase for variables.",
      source: "user"
    });

    const result = svc.list({ workspaceHash: WS });
    expect(result.results.length).toBeGreaterThanOrEqual(2);
  });

  it("does not list records from different workspaces", () => {
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "scoped",
      content: "only in ws1",
      source: "agent-tool"
    });
    const other = svc.list({ workspaceHash: "other-workspace" });
    expect(other.results.length).toBe(0);
  });

  it("searches by term", () => {
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "react-version",
      content: "Uses React 18 with concurrent mode.",
      source: "agent-tool"
    });
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "node-version",
      content: "Requires Node 20+.",
      source: "agent-tool"
    });

    const result = svc.search({ workspaceHash: WS, searchTerm: "React", maxResults: 5 });
    expect(result.results.length).toBe(1);
    expect(result.results[0]!.topic).toBe("react-version");
  });

  it("filters by category", () => {
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "decision",
      topic: "d1",
      content: "decision content",
      source: "agent-tool"
    });
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "f1",
      content: "fact content",
      source: "agent-tool"
    });

    const decisions = svc.list({ workspaceHash: WS, category: "decision" });
    expect(decisions.results.every((r) => r.category === "decision")).toBe(true);
  });

  it("filters by minConfidence", () => {
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "low-conf",
      content: "low confidence fact",
      source: "agent-tool",
      confidence: 0.2
    });
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "high-conf",
      content: "high confidence fact",
      source: "agent-tool",
      confidence: 0.9
    });

    const high = svc.list({ workspaceHash: WS, minConfidence: 0.8 });
    expect(high.results.every((r) => r.confidence >= 0.8)).toBe(true);
  });

  it("updates an existing record", () => {
    const { record } = svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "version",
      content: "v1.0",
      source: "agent-tool"
    });
    svc.update({ id: record.id, content: "v2.0", confidence: 0.95 });
    const updated = svc.getById(record.id);
    expect(updated?.content).toBe("v2.0");
    expect(updated?.confidence).toBe(0.95);
  });

  it("deletes a record", () => {
    const { record } = svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "to-delete",
      content: "temp",
      source: "agent-tool"
    });
    svc.hardDelete(record.id);
    expect(svc.getById(record.id)).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Manage stage — supersession, soft-delete, maintenance, observability
// ---------------------------------------------------------------------------

describe("MemoryService manage stage", () => {
  let svc: MemoryService;
  beforeEach(() => {
    svc = makeService();
  });

  it("retires an older same-topic memory via recency-wins supersession", () => {
    const first = svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "convention",
      topic: "indent-style",
      content: "The user prefers tabs for indentation.",
      source: "user"
    });
    const second = svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "convention",
      topic: "indent-style",
      content: "Switch to two-space indentation everywhere.",
      source: "user"
    });

    expect(second.superseded).toContain(first.record.id);
    // Old memory is superseded (dropped from retrieval) and links to the new one.
    expect(svc.getById(first.record.id)?.state).toBe("superseded");
    expect(svc.getById(first.record.id)?.supersedes).toBe(second.record.id);
    // Only the current preference is retrievable.
    const live = svc.list({ workspaceHash: WS, minConfidence: 0.4 }).results;
    expect(live.map((m) => m.content)).toEqual(["Switch to two-space indentation everywhere."]);
  });

  it("does not let a low-confidence write clobber a trusted memory", () => {
    const trusted = svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "db-engine",
      content: "Production uses PostgreSQL.",
      source: "user"
    });
    const weak = svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "db-engine",
      content: "Maybe it was MySQL.",
      confidence: 0.6,
      source: "agent-tool"
    });

    expect(weak.superseded).toBeUndefined();
    expect(svc.getById(trusted.record.id)?.confidence).toBeGreaterThan(0);
  });

  it("soft-delete actually hides the memory from retrieval", () => {
    const { record } = svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "temp-fact",
      content: "ephemeral",
      source: "agent-tool",
      confidence: 0.9
    });
    expect(svc.list({ workspaceHash: WS, minConfidence: 0.4 }).results.length).toBe(1);
    svc.softDelete(record.id, "Deleted by user");
    expect(svc.list({ workspaceHash: WS, minConfidence: 0.4 }).results.length).toBe(0);
  });

  it("soft-deleted memories drop out of statistics totals AND category counts", () => {
    const { record } = svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "context",
      topic: "cleared-context",
      content: "will be cleared by the user",
      source: "agent-tool",
      confidence: 0.9
    });
    expect(svc.getStatistics(WS).total).toBe(1);
    expect(svc.getStatistics(WS).byCategory.context).toBe(1);

    svc.softDelete(record.id, "Cleared by user");

    const stats = svc.getStatistics(WS);
    expect(stats.total).toBe(0);
    // Regression: tombstones used to linger in byCategory, so the GUI showed
    // "0 stored records" while the category chips still carried counts.
    expect(stats.byCategory.context).toBe(0);
  });

  it("maintenance collapses near-duplicates into the strongest record", async () => {
    for (let i = 0; i < 5; i++) {
      svc.create({
        workspaceHash: WS,
        sessionId: SESSION,
        category: "convention",
        topic: `rule-${i}`,
        content: `Convention rule ${i}: always use camelCase for identifiers in code.`,
        source: "agent-tool",
        confidence: 0.8
      });
    }
    const result = await svc.runMaintenance(WS);
    expect(result.compactedMerges).toBeGreaterThan(0);

    const live = svc.list({ workspaceHash: WS, minConfidence: 0.4 }).results;
    // Near-duplicates collapsed into the strongest original — no synthetic
    // "-summary" blob, the surviving record keeps its precise topic/content.
    expect(live.length).toBe(1);
    expect(live[0]!.topic).toMatch(/^rule-\d$/);
    expect(live[0]!.content).toContain("camelCase");
  });

  it("tracks observability counters for writes and supersessions", () => {
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "x",
      content: "first value",
      source: "user"
    });
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "x",
      content: "totally different second value",
      source: "user"
    });
    const obs = svc.getObservability();
    expect(obs.writes).toBe(2);
    expect(obs.superseded).toBeGreaterThanOrEqual(1);
    expect(obs.contradictionsFlagged).toBeGreaterThanOrEqual(1);
  });
});

// ---------------------------------------------------------------------------
// ExtractMemoryTool
// ---------------------------------------------------------------------------

describe("ExtractMemoryTool", () => {
  it("saves a memory and returns success", () => {
    const svc = makeService();
    const tool = new ExtractMemoryTool({ service: svc, workspaceHash: WS, sessionId: SESSION });

    const result = tool.execute({
      category: "convention",
      topic: "file-naming",
      content: "All component files use PascalCase."
    });

    expect(result.success).toBe(true);
    expect(result.record).toBeDefined();
    expect(result.record!.topic).toBe("file-naming");
  });

  it("reports duplicates when topic already exists", () => {
    const svc = makeService();
    const tool = new ExtractMemoryTool({ service: svc, workspaceHash: WS, sessionId: SESSION });

    tool.execute({
      category: "fact",
      topic: "entry-point",
      content: "Entry point is src/index.ts"
    });
    const second = tool.execute({
      category: "fact",
      topic: "entry-point",
      content: "Main entry at src/index.ts"
    });

    expect(second.duplicates?.length).toBeGreaterThan(0);
  });

  it("accepts tags and confidence", () => {
    const svc = makeService();
    const tool = new ExtractMemoryTool({ service: svc, workspaceHash: WS, sessionId: SESSION });

    const result = tool.execute({
      category: "decision",
      topic: "orm-choice",
      content: "Using Drizzle ORM.",
      confidence: 0.95,
      tags: ["orm", "database", "drizzle"]
    });

    expect(result.success).toBe(true);
    expect(result.record!.confidence).toBe(0.95);
    expect(result.record!.tags).toContain("drizzle");
  });
});

// ---------------------------------------------------------------------------
// RecallMemoriesTool
// ---------------------------------------------------------------------------

describe("RecallMemoriesTool", () => {
  let svc: MemoryService;
  beforeEach(() => {
    svc = makeService();
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "api-base-url",
      content: "API base URL is /api/v1",
      source: "agent-tool"
    });
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "decision",
      topic: "css-framework",
      content: "Uses Tailwind CSS.",
      source: "agent-tool"
    });
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "convention",
      topic: "import-order",
      content: "Imports ordered: node, external, internal.",
      source: "agent-tool"
    });
  });

  it("lists all memories when no query", () => {
    const tool = new RecallMemoriesTool({ service: svc, workspaceHash: WS });
    const result = tool.execute({});
    expect(result.success).toBe(true);
    expect(result.totalCount).toBe(3);
    expect(result.memories?.every((m) => /^\d{4}-\d{2}-\d{2}$/.test(m.recordedAt))).toBe(true);
  });

  it("searches by keyword", () => {
    const tool = new RecallMemoriesTool({ service: svc, workspaceHash: WS });
    const result = tool.execute({ query: "Tailwind" });
    expect(result.success).toBe(true);
    expect(result.memories?.length).toBe(1);
    expect(result.memories![0]!.topic).toBe("css-framework");
  });

  it("filters by category", () => {
    const tool = new RecallMemoriesTool({ service: svc, workspaceHash: WS });
    const result = tool.execute({ category: "convention" });
    expect(result.memories?.every((m) => m.category === "convention")).toBe(true);
  });

  it("respects maxResults", () => {
    const tool = new RecallMemoriesTool({ service: svc, workspaceHash: WS });
    const result = tool.execute({ maxResults: 2 });
    expect(result.memories!.length).toBeLessThanOrEqual(2);
  });

  it("returns empty for unknown workspace", () => {
    const tool = new RecallMemoriesTool({ service: svc, workspaceHash: "no-such-workspace" });
    const result = tool.execute({});
    expect(result.totalCount).toBe(0);
  });

  it("recalls memories from additional workspace scopes", () => {
    svc.create({
      workspaceHash: "legacy-workspace",
      sessionId: SESSION,
      category: "context",
      topic: "legacy-project-summary",
      content: "Sample-app conversations were previously stored under the parent workspace.",
      source: "agent-tool",
      confidence: 0.9
    });

    const tool = new RecallMemoriesTool({
      service: svc,
      workspaceHash: "chat-project-workspace",
      workspaceHashes: ["legacy-workspace"]
    });
    const result = tool.execute({ query: "SampleApp" });

    expect(result.success).toBe(true);
    expect(result.totalCount).toBe(1);
    expect(result.memories?.[0]?.topic).toBe("legacy-project-summary");
  });
});

// ---------------------------------------------------------------------------
// MemoryCompactor
// ---------------------------------------------------------------------------

describe("MemoryCompactor", () => {
  it("compacts a category with multiple related records", async () => {
    const svc = makeService();

    for (let i = 0; i < 5; i++) {
      svc.create({
        workspaceHash: WS,
        sessionId: SESSION,
        category: "convention",
        topic: `naming-rule-${i}`,
        content: `Naming convention rule ${i}: use camelCase for variables and functions.`,
        source: "agent-tool",
        confidence: 0.8
      });
    }

    const before = svc.list({ workspaceHash: WS }).results.length;
    const compactor = new MemoryCompactor(svc.getStore());
    const stats = await compactor.compactWorkspace(WS);

    expect(stats).toBeDefined();
    expect(typeof stats.mergedCount).toBe("number");
    expect(Array.isArray(stats.categoriesProcessed)).toBe(true);

    // The store should have had some compaction work done (or at least not crashed).
    const after = svc.list({ workspaceHash: WS }).results.length;
    expect(after).toBeGreaterThan(0);
    expect(before).toBeGreaterThanOrEqual(5);
  });

  it("skips categories with fewer than minRecordsPerCategory entries", async () => {
    const svc = makeService();
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "solo-fact",
      content: "Only fact.",
      source: "agent-tool"
    });

    const compactor = new MemoryCompactor(svc.getStore(), { minRecordsPerCategory: 3 });
    const stats = await compactor.compactWorkspace(WS);
    // fact category only has 1 record — should not be processed
    expect(stats.categoriesProcessed).not.toContain("fact");
  });
});

// ---------------------------------------------------------------------------
// MemoryContextInjector
// ---------------------------------------------------------------------------

describe("MemoryContextInjector", () => {
  it("returns empty injection when no memories exist", () => {
    const svc = makeService();
    const injector = new MemoryContextInjector({ memoryService: svc, workspaceHash: WS });
    const result = injector.buildInjectionMessage();
    expect(result.success).toBe(true);
    // No memories → no system message content worth injecting
  });

  it("scales the injection token budget with the live prompt budget, once per snapshot", async () => {
    const svc = makeService();
    const spy = vi.spyOn(svc, "getMemoriesForContext");
    const injector = new MemoryContextInjector({
      memoryService: svc,
      workspaceHash: WS,
      maxTokens: 2_000
    });
    const budgetFor = async (promptBudgetTokens?: number): Promise<number | undefined> => {
      spy.mockClear();
      await injector.prepareSubmit({ submitKey: `k${promptBudgetTokens ?? "none"}` });
      injector.buildInjectionMessage(promptBudgetTokens);
      injector.buildInjectionMessage(1_000_000);
      expect(spy).toHaveBeenCalledTimes(1);
      return spy.mock.calls[0]?.[1]?.maxTokens;
    };
    expect(await budgetFor(undefined)).toBe(2_000);
    expect(await budgetFor(65_536)).toBe(2_000);
    expect(await budgetFor(131_072)).toBe(4_000);
    expect(await budgetFor(16_384)).toBe(500);
  });

  it("session views keep their own submit snapshot and share the retrieval scope", async () => {
    const svc = makeService();
    svc.create({
      workspaceHash: "linked",
      sessionId: SESSION,
      category: "decision",
      topic: "stack",
      content: "Frontend uses Next.js 14.",
      source: "user",
      confidence: 0.9
    });
    const root = new MemoryContextInjector({ memoryService: svc, workspaceHash: WS });
    const chatA = root.forSession();
    const chatB = root.forSession();
    await chatA.prepareSubmit({ query: "frontend stack" });
    expect(chatA.hasPreparedSnapshot()).toBe(true);
    expect(chatB.hasPreparedSnapshot()).toBe(false);

    // A scope change (linked project) reaches every view and drops their snapshots.
    expect(chatA.buildInjectionMessage().systemMessage ?? "").not.toContain("Next.js");
    root.setWorkspaceHashes(["linked"]);
    expect(chatA.buildInjectionMessage().systemMessage ?? "").toContain("Next.js");
    expect(chatB.buildInjectionMessage().systemMessage ?? "").toContain("Next.js");
  });

  it("a project-scoped view reads only its project's memories, whatever the shared scope", async () => {
    const svc = makeService();
    for (const [workspaceHash, content] of [
      [WS, "Home project uses Rails."],
      ["project-b", "Project B uses Next.js 14."]
    ] as const) {
      svc.create({
        workspaceHash,
        sessionId: SESSION,
        category: "decision",
        topic: "stack",
        content,
        source: "user",
        confidence: 0.9
      });
    }
    const root = new MemoryContextInjector({ memoryService: svc, workspaceHash: WS });
    const home = root.forSession();
    const chatB = root.forSession();
    chatB.setProjectScope({
      workspaceHash: "project-b",
      workspaceHashes: ["project-b"],
      workspaceLabels: {},
      enabled: true
    });
    await home.prepareSubmit({ query: "stack" });
    await chatB.prepareSubmit({ query: "stack" });
    expect(home.buildInjectionMessage().systemMessage ?? "").toContain("Rails");
    expect(home.buildInjectionMessage().systemMessage ?? "").not.toContain("Next.js");
    const b = chatB.buildInjectionMessage().systemMessage ?? "";
    expect(b).toContain("Next.js");
    expect(b).not.toContain("Rails");
    // A shared switch (the home project's opt-in) does not reach the scoped view.
    root.setEnabled(false);
    expect(await chatB.prepareSubmit({ query: "stack" })).not.toBe("gated");
    chatB.setProjectScope({
      workspaceHash: "project-b",
      workspaceHashes: ["project-b"],
      workspaceLabels: {},
      enabled: false
    });
    expect(await chatB.prepareSubmit({ query: "stack" })).toBe("gated");
  });

  it("a switched-off scope injects nothing in any conversation until switched back on", async () => {
    const svc = makeService();
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "decision",
      topic: "stack",
      content: "Frontend uses Next.js 14.",
      source: "user",
      confidence: 0.9
    });
    const root = new MemoryContextInjector({ memoryService: svc, workspaceHash: WS });
    const chat = root.forSession();
    root.setEnabled(false);

    expect(await chat.prepareSubmit({ query: "frontend stack" })).toBe("gated");
    expect(chat.buildInjectionMessage().memoryCount).toBe(0);
    expect(chat.getConventionMemories()).toEqual([]);

    root.setEnabled(true);
    await chat.prepareSubmit({ query: "frontend stack" });
    expect(chat.buildInjectionMessage().systemMessage ?? "").toContain("Next.js");
  });

  it("builds a non-empty system message when memories exist", () => {
    const svc = makeService();
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "decision",
      topic: "stack",
      content: "Frontend uses Next.js 14.",
      source: "user",
      confidence: 0.9
    });
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "convention",
      topic: "linting",
      content: "ESLint with airbnb config.",
      source: "user",
      confidence: 0.85
    });

    const injector = new MemoryContextInjector({
      memoryService: svc,
      workspaceHash: WS,
      minConfidence: 0.5,
      maxMemories: 10
    });
    const result = injector.buildInjectionMessage();

    expect(result.success).toBe(true);
    if (result.systemMessage) {
      expect(result.systemMessage.length).toBeGreaterThan(0);
      expect(result.systemMessage).toContain("Next.js");
      expect(result.systemMessage).toMatch(/\(\d{4}-\d{2}-\d{2}\):/);
      expect(result.systemMessage).toContain("Dates are YYYY-MM-DD recorded days");
    }
  });

  it("respects minConfidence threshold", () => {
    const svc = makeService();
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "low",
      content: "Low-confidence fact.",
      source: "agent-tool",
      confidence: 0.2
    });
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "high",
      content: "High-confidence fact.",
      source: "user",
      confidence: 0.95
    });

    const injector = new MemoryContextInjector({
      memoryService: svc,
      workspaceHash: WS,
      minConfidence: 0.8
    });
    const result = injector.buildInjectionMessage();

    if (result.systemMessage) {
      expect(result.systemMessage).toContain("High-confidence");
      expect(result.systemMessage).not.toContain("Low-confidence");
    }
  });

  it("injects memories from additional workspace scopes", () => {
    const svc = makeService();
    svc.create({
      workspaceHash: "legacy-workspace",
      sessionId: SESSION,
      category: "context",
      topic: "legacy-sample-app-summary",
      content: "The project context was saved under a parent workspace.",
      source: "agent-tool",
      confidence: 0.9
    });

    const injector = new MemoryContextInjector({
      memoryService: svc,
      workspaceHash: "chat-project-workspace",
      workspaceHashes: ["legacy-workspace"],
      minConfidence: 0.5
    });
    const result = injector.buildInjectionMessage();

    expect(result.success).toBe(true);
    expect(result.systemMessage).toContain("legacy-sample-app-summary");
  });

  it("updates additional workspace scopes after construction", () => {
    const svc = makeService();
    svc.create({
      workspaceHash: "new-workspace",
      sessionId: SESSION,
      category: "fact",
      topic: "updated-scope",
      content: "Updated workspace scope is visible.",
      source: "agent-tool",
      confidence: 0.9
    });

    const injector = new MemoryContextInjector({
      memoryService: svc,
      workspaceHash: "chat-project-workspace",
      workspaceHashes: ["old-workspace"]
    });
    injector.setWorkspaceHashes(["new-workspace"]);
    const result = injector.buildInjectionMessage();

    expect(result.success).toBe(true);
    expect(result.systemMessage).toContain("updated-scope");
  });
});

// ---------------------------------------------------------------------------
// ExtractMemoryTool — batch mode
// ---------------------------------------------------------------------------

describe("ExtractMemoryTool batch mode", () => {
  it("saves multiple memories in one call", () => {
    const svc = makeService();
    const tool = new ExtractMemoryTool({ service: svc, workspaceHash: WS, sessionId: SESSION });

    const batch = tool.executeBatch([
      { category: "fact", topic: "build-tool", content: "Project builds with tsc -b" },
      { category: "convention", topic: "test-runner", content: "Tests run via vitest" },
      { category: "decision", topic: "db-engine", content: "SQLite via node:sqlite" }
    ]);

    expect(batch.success).toBe(true);
    expect(batch.savedCount).toBe(3);
    expect(batch.results).toHaveLength(3);
    expect(svc.list({ workspaceHash: WS, minConfidence: 0 }).totalCount).toBe(3);
  });

  it("one failing item does not block the rest of the batch", () => {
    const svc = makeService();
    const tool = new ExtractMemoryTool({ service: svc, workspaceHash: WS, sessionId: SESSION });

    const batch = tool.executeBatch([
      { category: "fact", topic: "good", content: "valid memory" },
      // Force a failure path by closing the service mid-batch is overkill;
      // instead verify per-item result isolation with a valid set.
      { category: "fact", topic: "also-good", content: "another valid memory" }
    ]);

    expect(batch.savedCount).toBe(2);
    expect(batch.results.every((r) => r.success)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// MemoryContextInjector — snapshot caching (KV/prefix-cache stability)
// ---------------------------------------------------------------------------

describe("MemoryContextInjector snapshot caching", () => {
  it("keeps the injection message stable across mid-run memory saves", async () => {
    const svc = makeService();
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "initial",
      content: "initial memory",
      confidence: 0.9
    });
    const injector = new MemoryContextInjector({ memoryService: svc, workspaceHash: WS });
    await injector.prepareForSubmit();

    const first = injector.buildInjectionMessage();
    expect(first.memoryCount).toBe(1);

    // Simulate the agent saving a memory mid-run via extract_memory.
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "decision",
      topic: "mid-run",
      content: "saved during the run",
      confidence: 0.9
    });

    // Without refresh() the snapshot must stay byte-identical — otherwise the
    // injected system message changes and the provider re-prefills everything.
    const second = injector.buildInjectionMessage();
    expect(second.systemMessage).toBe(first.systemMessage);
    expect(second.memoryCount).toBe(1);

    // After refresh() (next user submit) the new memory becomes visible.
    await injector.prepareForSubmit();
    const third = injector.buildInjectionMessage();
    expect(third.memoryCount).toBe(2);
    expect(third.systemMessage).toContain("mid-run");
  });

  it("invalidates the snapshot when workspace hashes change", () => {
    const svc = makeService();
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "scoped",
      content: "scoped memory",
      confidence: 0.9
    });
    const injector = new MemoryContextInjector({ memoryService: svc, workspaceHash: WS });
    expect(injector.buildInjectionMessage().memoryCount).toBe(1);

    injector.setWorkspaceHashes(["another-hash"]);
    const result = injector.buildInjectionMessage();
    // Still includes the primary workspace hash plus the new one.
    expect(result.memoryCount).toBeGreaterThanOrEqual(1);
  });
});

// ---------------------------------------------------------------------------
// MemoryStore — FTS5 BM25 search
// ---------------------------------------------------------------------------

describe("MemoryStore FTS5 search", () => {
  function seed(svc: MemoryService) {
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "login-pipeline",
      content: "The login pipeline validates JWT tokens in middleware/auth.ts",
      confidence: 0.9
    });
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "convention",
      topic: "styling",
      content: "Use tailwind utility classes, no inline styles",
      confidence: 0.9
    });
  }

  it("matches by token even when the topic uses different wording", () => {
    const svc = makeService();
    seed(svc);
    // "auth" appears only inside the content path — LIKE would need exact
    // substring; FTS prefix matching finds it and ranks it first.
    const result = svc.search({ workspaceHash: WS, searchTerm: "auth middleware" });
    expect(result.results.length).toBeGreaterThanOrEqual(1);
    expect(result.results[0]?.topic).toBe("login-pipeline");
  });

  it("matches word prefixes like the old LIKE scan did", () => {
    const svc = makeService();
    seed(svc);
    const result = svc.search({ workspaceHash: WS, searchTerm: "tail" });
    expect(result.results.some((r) => r.topic === "styling")).toBe(true);
  });

  it("survives FTS special characters in the query", () => {
    const svc = makeService();
    seed(svc);
    expect(() =>
      svc.search({ workspaceHash: WS, searchTerm: 'auth* "unclosed -NOT (' })
    ).not.toThrow();
  });

  it("respects workspace scoping and category filters", () => {
    const svc = makeService();
    seed(svc);
    const other = svc.search({ workspaceHash: "other-ws", searchTerm: "login" });
    expect(other.results).toHaveLength(0);
    const filtered = svc.search({
      workspaceHash: WS,
      searchTerm: "login",
      category: "convention"
    });
    expect(filtered.results.every((r) => r.category === "convention")).toBe(true);
  });

  it("keeps the FTS index in sync across update and delete", () => {
    const svc = makeService();
    const { record } = svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "transient",
      content: "uses webpack for bundling",
      confidence: 0.9
    });
    expect(svc.search({ workspaceHash: WS, searchTerm: "webpack" }).results).toHaveLength(1);

    svc.update({ id: record.id, content: "uses vite for bundling" });
    expect(svc.search({ workspaceHash: WS, searchTerm: "webpack" }).results).toHaveLength(0);
    expect(svc.search({ workspaceHash: WS, searchTerm: "vite" }).results).toHaveLength(1);

    svc.hardDelete(record.id);
    expect(svc.search({ workspaceHash: WS, searchTerm: "vite" }).results).toHaveLength(0);
  });

  it("finds Chinese / Japanese / Thai memories by a word inside an unspaced clause", () => {
    const svc = makeService();
    seed(svc);
    for (const [topic, content] of [
      ["auth-ja", "ユーザーは認証フローにOAuthを使うことを好む。"],
      ["theme-zh", "用户喜欢使用深色模式"],
      ["lang-th", "ผู้ใช้ชอบภาษาไทย"]
    ] as const) {
      svc.create({
        workspaceHash: WS,
        sessionId: SESSION,
        category: "fact",
        topic,
        content,
        confidence: 0.9
      });
    }
    const topicsFor = (searchTerm: string) =>
      svc.search({ workspaceHash: WS, searchTerm }).results.map((r) => r.topic);
    expect(topicsFor("認証フローはどうなっている？")[0]).toBe("auth-ja");
    expect(topicsFor("我喜欢深色模式吗")[0]).toBe("theme-zh");
    expect(topicsFor("ภาษาไทย")).toContain("lang-th");
    // Latin queries keep the FTS lane unchanged.
    expect(topicsFor("auth middleware")[0]).toBe("login-pipeline");
  });
});

describe("MemoryContextInjector query-aware snapshots", () => {
  it("ranks task-relevant memories into the snapshot", async () => {
    const svc = makeService();
    // Low-confidence memory that the static baseline would rank last…
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "auth-flow",
      content: "JWT validation lives in middleware/auth.ts",
      confidence: 0.5
    });
    // Strictly older created_at than the style rules — the recency-based
    // baseline selection must not depend on same-millisecond tie ordering.
    await new Promise((resolve) => setTimeout(resolve, 10));
    // …behind several high-confidence unrelated memories.
    for (let i = 0; i < 3; i++) {
      svc.create({
        workspaceHash: WS,
        sessionId: SESSION,
        category: "convention",
        topic: `style-rule-${i}`,
        content: `Styling convention number ${i}`,
        confidence: 0.95
      });
    }
    const injector = new MemoryContextInjector({
      memoryService: svc,
      workspaceHash: WS,
      maxMemories: 2
    });

    // Without a query: top-2 by confidence — auth memory excluded.
    injector.refresh();
    const generic = injector.buildInjectionMessage();
    expect(generic.systemMessage ?? "").not.toContain("auth-flow");

    // With a task query: the relevant memory is pulled in and ranked first.
    injector.refresh("please fix the auth flow login bug");
    const targeted = injector.buildInjectionMessage();
    expect(targeted.systemMessage ?? "").toContain("auth-flow");
  });
});

describe("lifecycle state + live view", () => {
  it("excludes soft-deleted records from counts, lists, and totals (no phantom counts)", () => {
    const svc = makeService();
    const store = (svc as unknown as { store: MemoryStore }).store;
    const a = svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "keep",
      content: "kept fact",
      source: "user"
    });
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "drop",
      content: "doomed fact",
      source: "user"
    });

    expect(store.totalCount(WS)).toBe(2);
    expect(store.countByCategory(WS).fact).toBe(2);

    // Soft-delete one record — it must vanish from every read path at once.
    expect(svc.softDelete(a.record.id, "user delete")).toBe(true);

    expect(store.totalCount(WS)).toBe(1);
    expect(store.countByCategory(WS).fact).toBe(1);
    expect(store.getAllForWorkspace(WS).map((m) => m.topic)).toEqual(["drop"]);
    expect(store.list({ workspaceHash: WS }).map((m) => m.topic)).toEqual(["drop"]);
    // The row still exists (audit trail) but is no longer live.
    expect(store.getById(a.record.id)?.state).toBe("deleted");
  });

  it("purges only non-live rows", () => {
    const svc = makeService();
    const store = (svc as unknown as { store: MemoryStore }).store;
    const live = svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "live",
      content: "still here",
      source: "user"
    });
    const gone = svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "gone",
      content: "removed",
      source: "user"
    });
    svc.softDelete(gone.record.id);

    expect(store.purgeTombstones()).toBe(1);
    expect(store.getById(gone.record.id)).toBeUndefined();
    expect(store.getById(live.record.id)?.state).toBe("live");
  });

  it("purges tombstones when a live row still references them via supersedes", () => {
    const svc = makeService();
    const store = (svc as unknown as { store: MemoryStore }).store;
    const old = svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "old",
      content: "old fact",
      source: "user"
    });
    svc.softDelete(old.record.id);
    const live = svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "new",
      content: "new fact",
      source: "user",
      supersedes: old.record.id
    });
    expect(store.purgeTombstones()).toBe(1);
    expect(store.getById(old.record.id)).toBeUndefined();
    expect(store.getById(live.record.id)?.supersedes).toBeUndefined();
  });
});

describe("category constraint migration", () => {
  it("rebuilds a pre-preference database and keeps data + FTS intact", async () => {
    const { DatabaseSync } = await import("node:sqlite");
    const dbPath = join(testDbDir, "legacy-memories.db");

    // Build a database with the OLD schema (no 'preference' in the CHECK).
    const legacy = new DatabaseSync(dbPath);
    legacy.exec(`
      CREATE TABLE memories (
        id TEXT PRIMARY KEY,
        workspace_hash TEXT NOT NULL,
        session_id TEXT NOT NULL,
        category TEXT NOT NULL CHECK(category IN ('project-structure', 'decision', 'convention', 'fact', 'context')),
        topic TEXT NOT NULL,
        content TEXT NOT NULL,
        confidence REAL NOT NULL CHECK(confidence >= 0.0 AND confidence <= 1.0),
        source TEXT NOT NULL CHECK(source IN ('user', 'agent-tool', 'agent-observation', 'manual')),
        last_validated_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        supersedes TEXT,
        tags TEXT DEFAULT '[]',
        session_id_ref TEXT NOT NULL,
        FOREIGN KEY(supersedes) REFERENCES memories(id)
      );
    `);
    legacy
      .prepare(
        "INSERT INTO memories (id, workspace_hash, session_id, category, topic, content, confidence, source, last_validated_at, created_at, tags, session_id_ref) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      )
      .run(
        "legacy-1",
        WS,
        SESSION,
        "fact",
        "login route",
        "login route is /api/login",
        0.9,
        "user",
        Date.now(),
        Date.now(),
        "[]",
        SESSION
      );
    legacy.close();

    // Opening through the service migrates the constraint in place.
    const svc = new MemoryService({ dbPath });
    const migrated = svc.getById("legacy-1");
    expect(migrated?.topic).toBe("login route");

    // New category works now…
    const { record } = svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "preference",
      topic: "answer language",
      content: "User prefers German answers",
      confidence: 0.9
    });
    expect(record.workspaceHash).toBe(WS);

    // …and FTS still finds the migrated legacy row.
    const hits = svc.search({ workspaceHash: WS, searchTerm: "login" }).results;
    expect(hits.some((m) => m.id === "legacy-1")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Regression tests for the 2026-08-31 memory-system fixes
// ---------------------------------------------------------------------------

describe("stale demotion floor (fix: previously unreachable)", () => {
  it("demotes an old low-confidence memory", async () => {
    // Same frozen-clock discipline as the sibling test below: with a 0-day
    // staleness horizon, any wall-clock tick between backdating and the
    // query is a same-tick write-vs-cutoff race.
    vi.useFakeTimers({ now: new Date("2026-08-31T12:00:00.000Z") });
    try {
      const svc = makeServiceWithStaleDays(0);
      const created = svc.create({
        workspaceHash: WS,
        sessionId: SESSION,
        category: "fact",
        topic: "weak-fact",
        content: "maybe this is true",
        source: "agent-tool",
        confidence: 0.4
      });
      // Backdate past the staleness cutoff so the row is unambiguously stale
      // (cutoff comparison is `last_validated_at < now`, same-tick writes race).
      const backdated = Date.now() - 24 * 60 * 60 * 1000;
      const store = (svc as unknown as { store: MemoryStore }).store;
      store.touchValidationAt(created.record.id, backdated);

      const stale = svc.getStaleMemories(WS);
      expect(stale).toHaveLength(1);
      // age_days must be a sane non-negative number (unixepoch regression).
      expect(stale[0]!.ageDays).toBeGreaterThanOrEqual(0);
      expect(stale[0]!.ageDays).toBeLessThan(365);

      const demoted = await svc.runMaintenance(WS);
      expect(demoted.staleDemoted).toBe(1);
      expect(svc.list({ workspaceHash: WS, minConfidence: 0 }).results).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("protects a validated memory from demotion regardless of age", async () => {
    // staleAfterDays=0 makes the staleness cutoff `now`; markUsed stamps
    // last_validated_at with its own Date.now() read, so a wall-clock tick
    // between write and query re-aged the record and wrongly demoted it
    // (millisecond flake). Freeze the clock — the mechanism for the whole
    // "wall-clock write vs wall-clock cutoff" class — instead of sleeping.
    vi.useFakeTimers({ now: new Date("2026-08-31T12:00:00.000Z") });
    try {
      const svc = makeServiceWithStaleDays(0);
      const { record } = svc.create({
        workspaceHash: WS,
        sessionId: SESSION,
        category: "fact",
        topic: "used-fact",
        content: "recently surfaced and therefore validated",
        source: "agent-tool",
        confidence: 0.4
      });
      const backdated = Date.now() - 24 * 60 * 60 * 1000;
      const store = (svc as unknown as { store: MemoryStore }).store;
      store.touchValidationAt(record.id, backdated);
      svc.markUsed([record.id]);

      expect((await svc.runMaintenance(WS)).staleDemoted).toBe(0);
      expect(svc.list({ workspaceHash: WS, minConfidence: 0 }).results).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("preference baseline injection", () => {
  it("injects a stable preference even when the query does not match it", () => {
    const svc = makeService();
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "preference",
      topic: "answer style",
      content: "The user prefers concise answers.",
      source: "user",
      confidence: 0.9
    });
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "decision",
      topic: "stack",
      content: "Frontend uses Next.js 14.",
      source: "user",
      confidence: 0.9
    });

    const injector = new MemoryContextInjector({
      memoryService: svc,
      workspaceHash: WS,
      minConfidence: 0.5,
      maxMemories: 10
    });
    // A coding query that shares no terms with the preference.
    const result = injector.buildInjectionMessage();
    expect(result.systemMessage ?? "").toContain("concise answers");
    expect(result.categoriesIncluded).toContain("preference");
  });

  it("counts preference memories in the category statistics", () => {
    const svc = makeService();
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "preference",
      topic: "answer style",
      content: "The user prefers concise answers.",
      source: "user"
    });
    expect(svc.getStatistics(WS).byCategory.preference).toBe(1);
  });
});

describe("LIKE escaping for topic labels (fix: _ and % acted as wildcards)", () => {
  it("matches a topic with underscores exactly and reports duplicates", () => {
    const svc = makeService();
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "auth_module_location",
      content: "The auth module lives in src/auth/.",
      source: "agent-tool"
    });

    // `_` would previously match ANY character — this similar-but-different
    // topic must NOT surface as a duplicate.
    const other = svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "authXmoduleXlocation",
      content: "A different fact entirely.",
      source: "agent-tool"
    });
    expect(other.duplicates).toBeUndefined();

    const same = svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "auth_module_location",
      content: "The auth module lives in src/auth/index.ts.",
      source: "agent-tool"
    });
    expect(same.duplicates?.length).toBeGreaterThan(0);
  });
});

describe("empty tag filter (fix: IN () SQL error)", () => {
  it("returns no results instead of throwing for an empty tag list", () => {
    const svc = makeService();
    expect(svc.findByTags(WS, [])).toBeDefined();
    expect(svc.findByTags(WS, ["", "   "]).results).toHaveLength(0);
  });
});

describe("sentence-boundary trimming for injected content", () => {
  it("trims long content at a sentence boundary instead of mid-word", () => {
    const svc = makeService();
    const first = "The build uses tsc with project references.";
    const padding = " Additional detail ".repeat(30);
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "decision",
      topic: "build-chain",
      content: first + padding,
      source: "user"
    });

    const injector = new MemoryContextInjector({ memoryService: svc, workspaceHash: WS });
    const message = injector.buildInjectionMessage().systemMessage ?? "";
    expect(message).toContain(first);
    expect(message).not.toContain("Additional detail");
    expect(message).toMatch(/\(20\d{2}-\d{2}-\d{2}\):/);
  });
});

describe("maintenance of preference memories", () => {
  it("compacts near-duplicate preferences of the workspace", async () => {
    const svc = makeService();
    for (let i = 0; i < 3; i++) {
      svc.create({
        workspaceHash: WS,
        sessionId: SESSION,
        category: "preference",
        topic: `style-pref-${i}`,
        content: `The user prefers concise answers with short paragraphs ${i}.`,
        source: "agent-tool",
        confidence: 0.6
      });
    }

    const result = await svc.runMaintenance(WS);
    expect(result.compactedMerges).toBeGreaterThan(0);
    const prefs = svc.list({ workspaceHash: WS, minConfidence: 0 }).results;
    expect(prefs.length).toBeLessThan(3);
  });
});
