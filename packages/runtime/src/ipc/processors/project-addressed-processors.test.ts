// A project page reads and edits ONE project's memory by naming its
// root; without a root (or with one the host does not accept) the focused
// chat's project answers as before.
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { MemoryService } from "../../memory/memory-service.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { handleMemoryAction, type MemoryProcessorContext } from "./memory-processor.js";
import { handleGenerationAction } from "./generation-processor.js";

const FOCUSED = "hash-focused";
const NAMED = "hash-named";
const OFF = "hash-off";
const ROOTS: Record<string, string> = { "/p/named": NAMED, "/p/off": OFF };

/** The `result` of a handled action. */
const resultOf = (reply: { handled: boolean }): unknown => (reply as { result?: unknown }).result;

let service: MemoryService;
let context: MemoryProcessorContext;

function remember(workspaceHash: string, topic: string): string {
  return service.create({
    workspaceHash,
    sessionId: "s1",
    category: "fact",
    topic,
    content: `${topic}: a durable detail about the board`,
    source: "user",
    confidence: 0.9
  }).record.id;
}

const live = (workspaceHash: string): string[] =>
  service.list({ workspaceHash, minConfidence: 0 }).results.map((row) => row.topic);

beforeEach(() => {
  service = new MemoryService({ dbPath: path.join(makeTempDirSync("mokun-addr-mem-"), "m.db") });
  const deps = {
    memoryService: service,
    projectMemoryFor: (root: string) =>
      ROOTS[root]
        ? { memoryService: root === "/p/off" ? null : service, workspaceHash: ROOTS[root] }
        : undefined
  } as unknown as IpcServerDeps;
  context = { deps, resolveMemoryWorkspaceHash: (value) => value ?? FOCUSED };
});

afterEach(() => service.close());

describe("a memory the user writes by hand", () => {
  it("is stored as the user's own in the named project and a model write does not retire it", async () => {
    const reply = await handleMemoryAction(context, "createMemory", {
      workspaceRoot: "/p/named",
      category: "decision",
      topic: " board colour ",
      content: " The board stays dark green. ",
      tags: ["design", 7]
    });

    expect(resultOf(reply)).toMatchObject({
      success: true,
      memory: {
        workspaceHash: NAMED,
        topic: "board colour",
        content: "The board stays dark green.",
        source: "user",
        confidence: 1,
        tags: ["design", "7"]
      }
    });
    service.create({
      workspaceHash: NAMED,
      sessionId: "s2",
      category: "decision",
      topic: "board colour",
      content: "Everything turns bright orange next quarter.",
      confidence: 0.95
    });
    expect(live(NAMED)).toEqual(["board colour", "board colour"]);
    expect(live(FOCUSED)).toEqual([]);
  });

  it("stands beside an earlier note on the same topic instead of replacing it", async () => {
    const note = { workspaceRoot: "/p/named", category: "fact", topic: "Team" };
    await handleMemoryAction(context, "createMemory", {
      ...note,
      content: "Four people work on the board."
    });
    await handleMemoryAction(context, "createMemory", {
      ...note,
      content: "The design is done by an agency."
    });

    expect(live(NAMED)).toEqual(["Team", "Team"]);
  });

  it("answers with an error where the project's memory is off", async () => {
    const reply = await handleMemoryAction(context, "createMemory", {
      workspaceRoot: "/p/off",
      category: "fact",
      topic: "board size",
      content: "Nineteen by nineteen."
    });

    expect(resultOf(reply)).toMatchObject({ success: false });
  });
});

describe("the Markdown export of a project's memory", () => {
  it("holds the named project's memories under the title the client gave", async () => {
    remember(FOCUSED, "focused-topic");
    remember(NAMED, "named-topic");

    const reply = await handleMemoryAction(context, "exportMemories", {
      workspaceRoot: "/p/named",
      title: "Go club"
    });

    const result = resultOf(reply) as { success: boolean; count: number; markdown: string };
    expect(result).toMatchObject({ success: true, count: 1, title: "Go club" });
    expect(result.markdown).toContain("# Go club\n");
    expect(result.markdown).toContain("### named-topic");
    expect(result.markdown).not.toContain("focused-topic");
  });
});

describe("the export's title", () => {
  it("is the chat project's name when the client sends none", async () => {
    remember(NAMED, "named-topic");
    (context.deps as { listChatProjectRecords?: () => unknown[] }).listChatProjectRecords = () => [
      { id: "go-club-1a2b3c", name: "Go club", rootPath: "/p/named" }
    ];

    const reply = await handleMemoryAction(context, "exportMemories", {
      workspaceRoot: "/p/named"
    });

    expect(resultOf(reply)).toMatchObject({ success: true, title: "Go club" });
    expect((resultOf(reply) as { markdown: string }).markdown.startsWith("# Go club\n")).toBe(true);
  });
});

describe("memory of a named project", () => {
  it("lists and counts the named project, not the focused one", async () => {
    remember(FOCUSED, "focused-topic");
    remember(NAMED, "named-topic");

    const named = await handleMemoryAction(context, "listMemories", { workspaceRoot: "/p/named" });
    expect(resultOf(named)).toMatchObject({ total: 1, memories: [{ topic: "named-topic" }] });
    const stats = await handleMemoryAction(context, "getMemoryStats", {
      workspaceRoot: "/p/named"
    });
    expect(resultOf(stats)).toMatchObject({ total: 1 });
    const plain = await handleMemoryAction(context, "listMemories", undefined);
    expect(resultOf(plain)).toMatchObject({ total: 1, memories: [{ topic: "focused-topic" }] });
  });

  it("clears only the named project", async () => {
    remember(FOCUSED, "focused-topic");
    remember(NAMED, "named-topic");

    const cleared = await handleMemoryAction(context, "clearMemories", {
      workspaceRoot: "/p/named",
      hard: true
    });
    expect(resultOf(cleared)).toEqual({ success: true, count: 1 });
    expect(live(NAMED)).toEqual([]);
    expect(live(FOCUSED)).toEqual(["focused-topic"]);
  });

  it("edits and deletes a row of the named project only", async () => {
    const own = remember(NAMED, "named-topic");
    const foreign = remember(FOCUSED, "focused-topic");

    const refused = await handleMemoryAction(context, "updateMemory", {
      workspaceRoot: "/p/named",
      id: foreign,
      topic: "changed"
    });
    expect(resultOf(refused)).toEqual({ success: false, error: "Memory not found" });
    const refusedDelete = await handleMemoryAction(context, "deleteMemory", {
      workspaceRoot: "/p/named",
      id: foreign,
      hard: true
    });
    expect(resultOf(refusedDelete)).toEqual({ success: false, error: "Memory not found" });
    expect(live(FOCUSED)).toEqual(["focused-topic"]);

    const updated = await handleMemoryAction(context, "updateMemory", {
      workspaceRoot: "/p/named",
      id: own,
      topic: "renamed"
    });
    expect(resultOf(updated)).toMatchObject({ success: true });
    const deleted = await handleMemoryAction(context, "deleteMemory", {
      workspaceRoot: "/p/named",
      id: own,
      hard: true
    });
    expect(resultOf(deleted)).toEqual({ success: true });
    expect(live(NAMED)).toEqual([]);
  });

  it("reports a project whose memory is off as empty and leaves its rows alone", async () => {
    remember(OFF, "off-topic");
    const listed = await handleMemoryAction(context, "listMemories", { workspaceRoot: "/p/off" });
    expect(resultOf(listed)).toEqual({ memories: [], total: 0 });
    const cleared = await handleMemoryAction(context, "clearMemories", {
      workspaceRoot: "/p/off",
      hard: true
    });
    expect(resultOf(cleared)).toMatchObject({ success: false });
    expect(live(OFF)).toEqual(["off-topic"]);
  });

  it("falls back to the focused project for a root the host does not accept", async () => {
    remember(FOCUSED, "focused-topic");
    remember(NAMED, "named-topic");
    const listed = await handleMemoryAction(context, "listMemories", {
      workspaceRoot: "/elsewhere"
    });
    expect(resultOf(listed)).toMatchObject({ total: 1, memories: [{ topic: "focused-topic" }] });
    // The older spelling, a scope hash, still names a project.
    const byHash = await handleMemoryAction(context, "listMemories", { workspaceHash: NAMED });
    expect(resultOf(byHash)).toMatchObject({ memories: [{ topic: "named-topic" }] });
  });
});

describe("knowledge sources and summary refresh of a named project", () => {
  it("passes the named root to the host", async () => {
    const getProjectKnowledgeSources = vi.fn(async () => [
      { path: "/p/named/docs", kind: "documents" }
    ]);
    const sourceStatus = vi.fn(() => ({ sources: [], other: null }));
    const deps = {
      getProjectKnowledgeEnabled: () => true,
      getProjectKnowledgeSources,
      getProjectKnowledgeIndex: () => ({
        status: () => ({ fileCount: 0, chunkCount: 0, lastIndexedAt: null, lastError: null }),
        sourceStatus,
        storage: () => ({ storageBytes: 0, embeddedChunkCount: 0, embeddableChunkCount: 0 }),
        isEmbeddingsEnabled: () => false,
        isPaused: () => false
      })
    } as unknown as IpcServerDeps;
    await handleMemoryAction(
      { deps, resolveMemoryWorkspaceHash: (value) => value ?? "" },
      "getProjectKnowledgeStatus",
      { workspaceRoot: "/p/named" }
    );
    expect(getProjectKnowledgeSources).toHaveBeenCalledWith("/p/named");
    expect(sourceStatus).toHaveBeenCalledWith([{ path: "/p/named/docs", kind: "documents" }]);
  });

  it("answers a named project from its own sources, not from another chat's failure", async () => {
    const stats = (over: object) => ({
      fileCount: 0,
      chunkCount: 0,
      lastIndexedAt: null,
      errorCount: 0,
      errors: [],
      ...over
    });
    const rootA = { path: "/p/a", label: "a", kind: "working-folder" };
    const rootB = { path: "/p/b", label: "b", kind: "working-folder" };
    const deps = {
      getProjectKnowledgeEnabled: () => true,
      getProjectKnowledgeSources: async (root?: string) => [root === "/p/a" ? rootA : rootB],
      getProjectKnowledgeIndex: () => ({
        // The shared index: a failure in A's folder, rows of both projects.
        status: () => ({
          fileCount: 4,
          chunkCount: 9,
          lastIndexedAt: 50,
          lastError: "A: unreadable"
        }),
        sourceStatus: async (sources: Array<{ path: string }>) => {
          const [source] = sources;
          const mine =
            source?.path === "/p/a"
              ? stats({
                  fileCount: 3,
                  chunkCount: 8,
                  lastIndexedAt: 50,
                  errorCount: 1,
                  errors: [{ path: "/p/a/x", error: "A: unreadable" }]
                })
              : stats({});
          return { sources: [{ ...source, ...mine }], other: stats({ fileCount: 1 }) };
        },
        storage: () => ({ storageBytes: 0, embeddedChunkCount: 0, embeddableChunkCount: 0 }),
        isEmbeddingsEnabled: () => false,
        isPaused: () => false
      })
    } as unknown as IpcServerDeps;
    const ask = async (workspaceRoot?: string) =>
      resultOf(
        await handleMemoryAction(
          { deps, resolveMemoryWorkspaceHash: (value) => value ?? "" },
          "getProjectKnowledgeStatus",
          workspaceRoot ? { workspaceRoot } : undefined
        )
      );
    expect(await ask("/p/a")).toMatchObject({
      fileCount: 3,
      chunkCount: 8,
      lastIndexedAt: 50,
      lastError: "A: unreadable",
      other: null
    });
    // A new empty project: nothing indexed, nothing failed, whatever the shared index holds.
    expect(await ask("/p/b")).toMatchObject({
      available: true,
      fileCount: 0,
      chunkCount: 0,
      lastIndexedAt: null,
      lastError: null,
      other: null
    });
    // Unnamed: the index in total, as before.
    expect(await ask()).toMatchObject({ fileCount: 4, lastError: "A: unreadable" });
  });

  it("refreshes only the named project, every project without one", async () => {
    const refreshWorkspaceSummary = vi.fn(async () => "summary");
    const context = {
      deps: { refreshWorkspaceSummary } as unknown as IpcServerDeps,
      broadcastState: vi.fn()
    };
    await handleGenerationAction(context as never, "refreshWorkspaceSummary", {
      workspaceRoot: "/p/named"
    });
    await handleGenerationAction(context as never, "refreshWorkspaceSummary", undefined);
    expect(refreshWorkspaceSummary).toHaveBeenNthCalledWith(1, "/p/named");
    expect(refreshWorkspaceSummary).toHaveBeenNthCalledWith(2, undefined);
  });
});
