import fs from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  defaultSettings,
  deleteSession,
  listSessions,
  loadSession,
  saveSession
} from "../agent/theme.js";
import type { AppSettings } from "../agent/theme-settings.js";
import type { EmbeddingProvider } from "../embeddings/embedding-provider.js";
import { MemoryService } from "../memory/memory-service.js";
import type { ImportBundle } from "./import-bundle.js";
import { commitImport, type CommitDeps } from "./import-commit.js";
import { readImportLedger } from "./import-ledger.js";
import { ImportSession } from "./import-preview.js";
import { undoImport } from "./import-undo.js";

/** Every distinct text gets its own axis, so no two memories look alike. */
class DistinctEmbeddings implements EmbeddingProvider {
  readonly id = "distinct";
  readonly dimensions = 64;
  private readonly seen = new Map<string, number>();
  isReady(): boolean {
    return true;
  }
  async warmup(): Promise<void> {}
  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((text) => {
      const axis = this.seen.get(text) ?? this.seen.size % 64;
      this.seen.set(text, axis);
      return Array.from({ length: 64 }, (_, i) => (i === axis ? 1 : 0));
    });
  }
}

const SHARED_ROOT = "/mokun/chat-workspace";
const previousHome = process.env.HOME;

interface World {
  deps: CommitDeps;
  service: MemoryService;
  settings: AppSettings;
  projects: Array<{ id: string; root: string; instructions?: string }>;
  attached: Array<{ project: string; filename?: string; text: string }>;
  configDir: string;
}

function makeWorld(): World {
  const configDir = makeTempDirSync("mokun-import-config-");
  const service = new MemoryService({
    dbPath: path.join(configDir, "memory.db"),
    embeddingProvider: new DistinctEmbeddings()
  });
  const world = {
    service,
    configDir,
    settings: { ...defaultSettings } as AppSettings,
    projects: [] as World["projects"],
    attached: [] as World["attached"]
  };
  const deps: CommitDeps = {
    configDir,
    memoryService: service,
    workspaceHash: "focused",
    listChatProjectRecords: () => [{ id: "default-chat", rootPath: SHARED_ROOT }],
    projectMemoryFor: (root) => ({
      workspaceHash: `hash:${root}`,
      memoryService:
        root === SHARED_ROOT && world.settings.chatSpaceMemoryEnabled !== true ? null : service
    }),
    getSettings: () => ({ ...world.settings }),
    updateSettings: (next) => {
      world.settings = next;
    },
    createChatProject: ({ name }) => {
      const id = `${name.toLowerCase().replace(/\W+/g, "-")}-${world.projects.length}`;
      const root = `/mokun/projects/${id}`;
      world.projects.push({ id, root });
      return { id, name, workspaceRoot: root };
    },
    updateChatProject: ({ id, instructions }) => {
      const project = world.projects.find((p) => p.id === id)!;
      if (instructions) project.instructions = instructions;
      return { id, name: id, workspaceRoot: project.root };
    },
    attachChatProjectDocument: ({ id, path: file, filename }) => {
      world.attached.push({
        project: id,
        ...(filename ? { filename } : {}),
        text: fs.readFileSync(file, "utf8")
      });
      return { success: true };
    }
  };
  return Object.assign(world, { deps }) as World;
}

function bundle(): ImportBundle {
  const chat = (id: string, title: string) => ({
    id,
    title,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_900_000,
    messages: [
      { role: "user" as const, text: `Question in ${title}`, createdAt: 1_700_000_000_000 },
      { role: "assistant" as const, text: `Answer in ${title}`, createdAt: 1_700_000_100_000 }
    ]
  });
  return {
    app: "claude",
    memories: [
      {
        id: "m1",
        text: "Mara likes tea",
        flags: { secret: false, past: false },
        defaultKeep: true,
        category: "preference",
        date: "2024-02-02"
      },
      {
        id: "m2",
        text: "Beds are four",
        projectId: "p1",
        flags: { secret: false, past: false },
        defaultKeep: true
      },
      {
        id: "m3",
        text: "Dropped by the user",
        flags: { secret: false, past: false },
        defaultKeep: true
      }
    ],
    projects: [
      {
        id: "p1",
        name: "Garden",
        instructions: "Answer as a gardener.",
        files: [{ name: "../beds.md", text: "Bed one holds beans." }],
        conversations: [chat("c1", "Beans")]
      }
    ],
    conversations: [chat("c2", "Loose talk")],
    skipped: 0
  };
}

describe("commitImport and undoImport", () => {
  beforeEach(() => {
    process.env.HOME = makeTempDirSync("mokun-import-home-");
  });
  afterEach(() => {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
  });

  it("stores the selection through the existing owners and undo removes exactly that", async () => {
    const world = makeWorld();
    const session = new ImportSession();
    const { previewId } = session.put(bundle());
    const result = await commitImport(
      world.deps,
      {
        previewId,
        profile: { preferredName: "Mara" },
        style: { answerLength: "brief" },
        memories: [
          { id: "m1", text: "Mara likes green tea" },
          { id: "m2", text: "Beds are four" },
          { id: "unknown", text: "not in the preview" }
        ],
        projectIds: ["p1"],
        chats: "searchable",
        rememberGeneralChats: true
      },
      session
    );
    expect(result.counts).toEqual({ memories: 2, projects: 1, files: 1, chats: 2 });
    expect(result.generalMemoryInactive).toBeUndefined();
    expect(session.get(previewId)).toBeUndefined();

    expect(world.settings).toMatchObject({
      preferredName: "Mara",
      answerLength: "brief",
      chatSpaceMemoryEnabled: true
    });
    expect(world.projects[0]?.instructions).toBe("Answer as a gardener.");
    expect(world.attached).toEqual([
      { project: world.projects[0]!.id, filename: "beds.md", text: "Bed one holds beans." }
    ]);

    const general = world.service.list({
      workspaceHash: `hash:${SHARED_ROOT}`,
      minConfidence: 0
    }).results;
    expect(general.map((m) => m.content)).toEqual(["Mara likes green tea"]);
    expect(general[0]).toMatchObject({ source: "user", category: "preference" });
    expect(general[0]?.tags).toEqual(["imported:claude", `import:${result.batchId}`]);
    const inProject = world.service.list({
      workspaceHash: `hash:${world.projects[0]!.root}`,
      minConfidence: 0
    }).results;
    expect(inProject.map((m) => m.content)).toEqual(["Beds are four"]);

    const metas = listSessions().filter((meta) => meta.importedFrom);
    expect(metas).toHaveLength(2);
    expect(metas[0]?.importedFrom).toEqual({ app: "claude", batchId: result.batchId });
    expect(metas.every((meta) => meta.archivedAt !== undefined)).toBe(true);
    const beans = metas.find((meta) => meta.workspaceRoot === world.projects[0]!.root);
    expect(beans?.title).toBe("Beans");
    expect(beans?.updatedAt).toBe(1_700_000_900_000);
    const stored = loadSession(beans!.id);
    expect(stored?.importedFrom?.batchId).toBe(result.batchId);
    expect(stored?.messages.map((m) => m.text)).toEqual(["Question in Beans", "Answer in Beans"]);

    // A later save of the chat (the user continues it) keeps the marker.
    saveSession(
      beans!.id,
      {
        messages: [...stored!.messages, { role: "user", text: "One more", createdAt: Date.now() }]
      },
      world.settings,
      beans!.workspaceRoot
    );
    expect(loadSession(beans!.id)?.importedFrom?.batchId).toBe(result.batchId);

    expect(readImportLedger(world.configDir)).toHaveLength(1);
    const removedProjects: string[] = [];
    const undone = await undoImport(
      {
        ...world.deps,
        deleteSession: (id) => deleteSession(id),
        deleteProject: async ({ projectId }) => {
          removedProjects.push(projectId!);
          return { deletedSessionIds: [] };
        }
      },
      result.batchId,
      session
    );
    expect(undone).toEqual({ success: true, removed: { memories: 2, chats: 2, projects: 2 } });
    expect(removedProjects.sort()).toEqual(world.projects.map((p) => p.id).sort());
    expect(listSessions().filter((meta) => meta.importedFrom)).toEqual([]);
    expect(
      world.service.list({ workspaceHash: `hash:${SHARED_ROOT}`, minConfidence: 0 }).results
    ).toEqual([]);
    expect(readImportLedger(world.configDir)).toEqual([]);
  });

  it("writes general memories without turning the setting on and says they are inactive", async () => {
    const world = makeWorld();
    const session = new ImportSession();
    const { previewId } = session.put(bundle());
    const result = await commitImport(
      world.deps,
      {
        previewId,
        memories: [{ id: "m1", text: "Mara likes tea" }],
        projectIds: [],
        chats: "none"
      },
      session
    );
    expect(result).toMatchObject({
      counts: { memories: 1, projects: 0, chats: 0 },
      generalMemoryInactive: true
    });
    expect(world.settings.chatSpaceMemoryEnabled).not.toBe(true);
    expect(listSessions().filter((meta) => meta.importedFrom)).toEqual([]);
  });

  it("refuses an expired preview", async () => {
    const world = makeWorld();
    await expect(
      commitImport(
        world.deps,
        { previewId: "gone", memories: [], projectIds: [], chats: "none" },
        new ImportSession()
      )
    ).rejects.toThrow(/expired/);
  });

  it("learns from the imported chats in the background and ties the memories to the batch", async () => {
    const world = makeWorld();
    const session = new ImportSession();
    const { previewId } = session.put(bundle());
    const gateway = {
      streamChatCompletion: () =>
        (async function* () {
          yield {
            choices: [
              {
                index: 0,
                delta: { content: "fact | Chat habit | Mara asks about beans often. | 3" }
              }
            ]
          } as never;
        })()
    };
    const result = await commitImport(
      { ...world.deps, gatewayForProvider: () => gateway as never },
      {
        previewId,
        memories: [],
        projectIds: ["p1"],
        chats: "sidebar",
        rememberGeneralChats: true,
        learn: { provider: "local", model: "test-model" }
      },
      session
    );
    expect(result.learning).toBe(true);
    await session.learning.settled();
    const ledger = readImportLedger(world.configDir)[0]!;
    expect(ledger.memories.length).toBeGreaterThan(0);
    const learned = world.service.getById(ledger.memories[0]!.id);
    expect(learned?.tags).toContain(`import:${result.batchId}`);
    expect(learned?.source).toBe("agent-observation");
  });
});
