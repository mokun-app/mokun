import { describe, it, expect, beforeEach } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import { join } from "node:path";

import { rowToRecord, normalizeMemoryTags } from "./memory-store-schema.js";
import { MemoryService } from "./memory-service.js";
import { handleMemoryAction } from "../ipc/processors/memory-processor.js";
import type { IpcServerDeps } from "../ipc/ipc-server-deps.js";

const WS = "parity-workspace-hash";
const SESSION = "parity-session-1";

let testDbDir: string;

beforeEach(() => {
  testDbDir = makeTempDirSync("mokun-chips-parity-");
});

function makeService() {
  const dbPath = join(testDbDir, `mem-${Math.random().toString(36).slice(2)}.db`);
  return new MemoryService({ dbPath });
}

function makeContext(svc: MemoryService): Parameters<typeof handleMemoryAction>[0] {
  return {
    deps: { memoryService: svc } as unknown as IpcServerDeps,
    resolveMemoryWorkspaceHash: (value?: string) => value ?? WS
  };
}

/**
 * The chips (getMemoryStats → countByCategory) count every `state='live'` row,
 * while the list (listMemories) applies whatever filter the IPC handler uses.
 * Any divergence between the two predicates manifests as "chips show counts,
 * list is empty" — one malformed tag row once hid 119 memories behind Swift's
 * all-or-nothing decode. Every record the chips count must be listable.
 */
describe("chips ↔ list parity", () => {
  it("normalizeMemoryTags coerces scalars and drops non-scalar junk", () => {
    expect(normalizeMemoryTags(["a", 2026, true, null, { x: 1 }, ["nested"], "  b  ", ""])).toEqual(
      ["a", "2026", "true", "b"]
    );
    expect(normalizeMemoryTags("not-an-array")).toEqual([]);
    expect(normalizeMemoryTags(undefined)).toEqual([]);
  });

  it("rowToRecord never throws and always yields string[] tags", () => {
    const base = {
      id: "mem_x",
      workspace_hash: WS,
      session_id: SESSION,
      category: "fact",
      topic: "t",
      content: "c",
      confidence: 0.7,
      source: "agent-tool",
      last_validated_at: 1,
      created_at: 1,
      supersedes: null as string | null,
      tags: '["gemma","google","open-weight",2026]',
      session_id_ref: SESSION,
      state: "live",
      deleted_at: null as number | null
    };
    // The exact poison shape from the field: bare number in tags.
    expect(rowToRecord(base).tags).toEqual(["gemma", "google", "open-weight", "2026"]);
    // Unparseable tags column degrades to [] instead of throwing.
    expect(rowToRecord({ ...base, tags: "{not json" }).tags).toEqual([]);
    expect(rowToRecord({ ...base, tags: null as unknown as string }).tags).toEqual([]);
    // Non-array JSON degrades to [].
    expect(rowToRecord({ ...base, tags: '"just a string"' }).tags).toEqual([]);
  });

  it("a record created with mixed-type tags reads back with string[] tags", () => {
    const svc = makeService();
    const { record } = svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "model-landscape",
      content: "gemma and google open-weight releases",
      // Cast mirrors the tool-call boundary: the JSON schema says string[],
      // but a local model / sync peer can hand us anything.
      tags: ["gemma", "google", 2026] as unknown as string[]
    });
    expect(record.tags).toEqual(["gemma", "google", "2026"]);

    const reread = svc.getById(record.id);
    expect(reread?.tags).toEqual(["gemma", "google", "2026"]);
  });

  it("IPC listMemories returns every live row the chips count, regardless of confidence", async () => {
    const svc = makeService();
    // The legacy floor was 0.011 — rows at or below it were counted by chips
    // but invisible to the list.
    const { record: low } = svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "floor-edge",
      content: "confidence just above zero",
      confidence: 0.005
    });

    const result = (await handleMemoryAction(makeContext(svc), "listMemories", {
      workspaceHash: WS,
      maxResults: 100
    })) as unknown as {
      handled: boolean;
      result: { memories: Array<{ id: string }>; total: number };
    };

    expect(result.result.total).toBe(1);
    expect(result.result.memories.map((m) => m.id)).toContain(low.id);
  });

  it("clearMemories via IPC reaches rows below the old confidence floor", async () => {
    const svc = makeService();
    svc.create({
      workspaceHash: WS,
      sessionId: SESSION,
      category: "fact",
      topic: "clear-target",
      content: "should be cleared",
      confidence: 0.005
    });

    const result = (await handleMemoryAction(makeContext(svc), "clearMemories", {
      workspaceHash: WS
    })) as unknown as { handled: boolean; result: { count: number } };
    expect(result.result.count).toBe(1);
    expect(svc.list({ workspaceHash: WS, minConfidence: 0 }).results).toHaveLength(0);
  });
});
