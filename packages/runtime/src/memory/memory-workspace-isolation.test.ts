/**
 * Memories are strictly scoped to the workspace that wrote them: a workspace
 * reads another one only through an explicit read-only link, and nothing is
 * visible everywhere by default.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";

import { ExtractMemoryTool } from "./extract-memory-tool.js";
import { MemoryContextInjector } from "./memory-context-injector.js";
import { MemoryService } from "./memory-service.js";
import { RecallMemoriesTool } from "./recall-memories-tool.js";
import { normalizeWorkspaceHashes } from "./workspace-scope.js";

const WS_A = "workspace-a";
const WS_B = "workspace-b";
const SESSION = "session-1";

let svc: MemoryService;

beforeEach(() => {
  svc = new MemoryService({ dbPath: path.join(makeTempDirSync("mokun-mem-isolation-"), "m.db") });
});

afterEach(() => {
  svc.close();
});

function saveIn(workspaceHash: string, category: "preference" | "fact", topic: string): string {
  return svc.create({
    workspaceHash,
    sessionId: SESSION,
    category,
    topic,
    content: `${topic}: durable detail about the kanban board`,
    source: "user",
    confidence: 0.9
  }).record.id;
}

function injected(workspaceHash: string, linked?: string[]): string {
  const injector = new MemoryContextInjector({
    memoryService: svc,
    workspaceHash,
    ...(linked ? { workspaceHashes: linked } : {}),
    minConfidence: 0.5,
    maxMemories: 10
  });
  return injector.buildInjectionMessage().systemMessage ?? "";
}

describe("workspace memory scope", () => {
  it("keeps a preference written in A inside A", () => {
    const id = saveIn(WS_A, "preference", "offline-first-boards");
    expect(svc.getById(id)?.workspaceHash).toBe(WS_A);
    expect(svc.list({ workspaceHash: WS_A, minConfidence: 0 }).results.map((m) => m.id)).toEqual([
      id
    ]);
  });

  it("reads nothing implicitly: B sees none of A's memories, preference or not", () => {
    saveIn(WS_A, "preference", "offline-first-boards");
    saveIn(WS_A, "fact", "column-layout");
    expect(normalizeWorkspaceHashes(WS_B)).toEqual([WS_B]);
    expect(injected(WS_B)).not.toContain("offline-first-boards");
    expect(injected(WS_B)).not.toContain("column-layout");
    const recall = new RecallMemoriesTool({ service: svc, workspaceHash: WS_B });
    expect(recall.execute({}).memories ?? []).toEqual([]);
    expect(recall.execute({ query: "kanban" }).memories ?? []).toEqual([]);
  });

  it("shows A's memories in B only after B links A", () => {
    saveIn(WS_A, "preference", "offline-first-boards");
    expect(injected(WS_B, [WS_A])).toContain("offline-first-boards");
    const recall = new RecallMemoriesTool({
      service: svc,
      workspaceHash: WS_B,
      workspaceHashes: [WS_A]
    });
    expect(recall.execute({}).memories?.map((m) => m.topic)).toContain("offline-first-boards");
  });

  it("keeps the link read-only: B's extract tool writes into B, never into A", () => {
    const aId = saveIn(WS_A, "fact", "column-layout");
    const tool = new ExtractMemoryTool({ service: svc, workspaceHash: WS_B, sessionId: SESSION });
    const result = tool.execute({
      category: "preference",
      topic: "column-layout",
      content: "Columns are collapsed by default in this board."
    });
    expect(result.record?.workspaceHash).toBe(WS_B);
    expect(svc.list({ workspaceHash: WS_A, minConfidence: 0 }).results.map((m) => m.id)).toEqual([
      aId
    ]);
    expect(svc.getById(aId)?.state).toBe("live");
    expect(svc.list({ workspaceHash: WS_B, minConfidence: 0 }).results).toHaveLength(1);
  });
});
