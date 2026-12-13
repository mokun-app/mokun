import fs from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { defaultSettings, deleteSession, listSessions } from "../../agent/theme.js";
import { MemoryService } from "../../memory/memory-service.js";
import { ImportSession } from "../../import/import-preview.js";
import { assertIpcMethodParams } from "../protocol.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { handleImportAction } from "./import-processor.js";

const previousHome = process.env.HOME;

describe("import processor", () => {
  beforeEach(() => {
    process.env.HOME = makeTempDirSync("mokun-import-ipc-home-");
  });
  afterEach(() => {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
  });

  it("previews, commits, reports status and undoes through the IPC methods", async () => {
    const configDir = makeTempDirSync("mokun-import-ipc-");
    const memoryService = new MemoryService({ dbPath: path.join(configDir, "memory.db") });
    const projects: string[] = [];
    const deps = {
      configDir,
      memoryService,
      workspaceHash: "hash",
      gateway: {},
      store: { getState: () => ({ activeModel: "" }) },
      getSettings: () => ({ ...defaultSettings }),
      updateSettings: vi.fn(),
      projectMemoryFor: () => undefined,
      listChatProjectRecords: () => [],
      createChatProject: ({ name }: { name: string }) => {
        projects.push(name);
        return { id: "p-1", name, workspaceRoot: "/mokun/projects/p-1" };
      },
      deleteSession: (id: string) => deleteSession(id),
      deleteProject: async () => ({ deletedSessionIds: [] })
    } as unknown as IpcServerDeps;
    const session = new ImportSession();
    const context = {
      deps,
      session,
      broadcastState: vi.fn(),
      broadcastSessionListUpdated: vi.fn()
    };
    const dir = makeTempDirSync("mokun-import-ipc-src-");
    fs.writeFileSync(
      path.join(dir, "chat.json"),
      JSON.stringify({
        conversationId: "l1",
        title: "Chess",
        messages: [
          {
            messageId: "a",
            isCreatedByUser: true,
            text: "Opening ideas?",
            createdAt: "2024-02-01T10:00:00Z"
          },
          {
            messageId: "b",
            parentMessageId: "a",
            sender: "Assistant",
            text: "Try the Italian.",
            createdAt: "2024-02-01T10:00:09Z"
          }
        ]
      })
    );

    expect(() => assertIpcMethodParams("previewImport", { paths: [], sort: false })).toThrow();
    const params = { paths: [dir], sort: false };
    assertIpcMethodParams("previewImport", params);
    const preview = (await handleImportAction(context, "previewImport", params)) as {
      result: {
        success: boolean;
        previewId: string;
        app: string;
        sorted: boolean;
        looseConversations: { count: number };
      };
    };
    expect(preview.result).toMatchObject({
      success: true,
      app: "librechat",
      sorted: false,
      looseConversations: { count: 1 }
    });

    const commitParams = {
      previewId: preview.result.previewId,
      memories: [],
      projectIds: [],
      chats: "sidebar"
    };
    assertIpcMethodParams("commitImport", commitParams);
    const commit = (await handleImportAction(context, "commitImport", commitParams)) as {
      result: { success: boolean; batchId: string; counts: { chats: number } };
    };
    expect(commit.result).toMatchObject({ success: true, counts: { chats: 1 } });
    expect(projects).toEqual(["LibreChat"]);
    expect(listSessions().filter((meta) => meta.importedFrom?.app === "librechat")).toHaveLength(1);

    const status = (await handleImportAction(context, "getImportStatus", undefined)) as {
      result: { batches: Array<{ batchId: string; counts: { chats: number } }> };
    };
    expect(status.result.batches).toMatchObject([
      { batchId: commit.result.batchId, counts: { chats: 1 } }
    ]);

    const again = await handleImportAction(context, "commitImport", commitParams);
    expect((again as { result: { code: string } }).result.code).toBe("expired");

    const undone = await handleImportAction(context, "undoImport", {
      batchId: commit.result.batchId
    });
    expect((undone as { result: { success: boolean } }).result.success).toBe(true);
    expect(listSessions().filter((meta) => meta.importedFrom)).toEqual([]);
  });

  it("refuses an unrecognized export and ignores other methods", async () => {
    const dir = makeTempDirSync("mokun-import-ipc-bad-");
    fs.writeFileSync(path.join(dir, "x.json"), JSON.stringify({ nothing: true }));
    const context = {
      deps: { store: { getState: () => ({ activeModel: "" }) } } as unknown as IpcServerDeps,
      session: new ImportSession(),
      broadcastState: vi.fn(),
      broadcastSessionListUpdated: vi.fn()
    };
    const result = await handleImportAction(context, "previewImport", {
      paths: [dir],
      sort: false
    });
    expect(result).toMatchObject({ result: { success: false, code: "unrecognized" } });
    expect(() =>
      assertIpcMethodParams("previewImport", { paste: { text: "x" }, paths: [dir], sort: false })
    ).toThrow();
    expect(() => assertIpcMethodParams("previewImport", { sort: false })).toThrow();
    const pasted = await handleImportAction(context, "previewImport", {
      paste: { text: "- Mara likes tea", app: "gemini" },
      sort: false
    });
    expect(pasted).toMatchObject({ result: { success: true, app: "gemini" } });
    expect(await handleImportAction(context, "listMemories", {})).toEqual({ handled: false });
  });
});
