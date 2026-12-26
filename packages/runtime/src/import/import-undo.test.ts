import fs from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { deleteSession, listSessions, loadSession, saveSession } from "../agent/theme.js";
import { defaultSettings } from "../settings/default-settings.js";
import type { ImportBundle, ImportedConversation } from "./import-bundle.js";
import { commitImport } from "./import-commit.js";
import { putImportBatch, readImportLedger } from "./import-ledger.js";
import { ImportSession } from "./import-preview.js";
import { undoImport, type UndoDeps } from "./import-undo.js";

const previousHome = process.env.HOME;

function chat(id: string, title: string, at: number): ImportedConversation {
  return {
    id,
    title,
    createdAt: at,
    updatedAt: at,
    messages: [
      { role: "user", text: `Question in ${title}`, createdAt: at },
      { role: "assistant", text: `Answer in ${title}`, createdAt: at }
    ]
  };
}

/** "Seeds" comes without any date, as some exports do. */
function bundle(): ImportBundle {
  return {
    app: "claude",
    memories: [],
    projects: [
      {
        id: "p1",
        name: "Garden",
        files: [],
        conversations: [chat("c1", "Beans", 1_700_000_000_000), chat("c2", "Seeds", 0)]
      }
    ],
    conversations: [chat("c3", "Loose talk", 1_700_000_000_000)],
    skipped: 0
  };
}

async function importGarden() {
  const configDir = fs.realpathSync(makeTempDirSync("mokun-import-config-"));
  const projects: Array<{ id: string; rootPath: string; name: string }> = [];
  const deps: UndoDeps = {
    configDir,
    memoryService: null,
    workspaceHash: "focused",
    listChatProjectRecords: () => [...projects],
    deleteSession: (id) => deleteSession(id),
    deleteProject: async ({ projectId }) => {
      const index = projects.findIndex((project) => project.id === projectId);
      fs.rmSync(projects[index]!.rootPath, { recursive: true });
      projects.splice(index, 1);
      return { deletedSessionIds: [] };
    }
  };
  const session = new ImportSession();
  const { previewId } = session.put(bundle());
  const { batchId } = await commitImport(
    {
      ...deps,
      createChatProject: ({ name }) => {
        const id = `project-${projects.length}`;
        const rootPath = path.join(configDir, id);
        fs.mkdirSync(rootPath);
        const manifest = { id, name, createdAt: Date.now() / 1000 };
        fs.writeFileSync(path.join(rootPath, ".mokun-chat-project.json"), JSON.stringify(manifest));
        projects.push({ id, rootPath, name });
        return { id, name, workspaceRoot: rootPath };
      }
    },
    { previewId, memories: [], projectIds: ["p1"], chats: "sidebar" },
    session
  );
  const chatId = (title: string) => listSessions().find((meta) => meta.title === title)!.id;
  return { configDir, deps, session, batchId, projects, chatId };
}

/** The user answers in a chat some time after the import. */
async function continueChat(id: string): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 5));
  const stored = loadSession(id)!;
  saveSession(
    id,
    {
      messages: [...stored.messages, { role: "user", text: "And leeks?", createdAt: Date.now() }]
    },
    defaultSettings,
    stored.workspaceRoot
  );
}

describe("undoImport and chats continued since the import", () => {
  beforeEach(() => {
    process.env.HOME = makeTempDirSync("mokun-import-home-");
  });
  afterEach(() => {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
  });

  it("removes an untouched batch entirely, undated chats included", async () => {
    const { configDir, deps, session, batchId, projects } = await importGarden();

    const undone = await undoImport(deps, batchId, session);

    expect(undone).toEqual({ success: true, removed: { memories: 0, chats: 3, projects: 2 } });
    expect(listSessions()).toEqual([]);
    expect(projects).toEqual([]);
    expect(readImportLedger(configDir)).toEqual([]);
  });

  it("does not take a notice added to a chat for a continuation", async () => {
    const { deps, session, batchId, chatId } = await importGarden();
    const id = chatId("Beans");
    const stored = loadSession(id)!;
    saveSession(
      id,
      {
        messages: [...stored.messages, { role: "system", text: "Notice", createdAt: Date.now() }]
      },
      defaultSettings,
      stored.workspaceRoot
    );

    const undone = await undoImport(deps, batchId, session);

    expect(undone.removed).toEqual({ memories: 0, chats: 3, projects: 2 });
    expect(undone.kept).toBeUndefined();
  });

  it.each(["Beans", "Seeds"])("keeps the continued chat %s and its project", async (title) => {
    const { configDir, deps, session, batchId, projects, chatId } = await importGarden();
    const id = chatId(title);
    await continueChat(id);

    const undone = await undoImport(deps, batchId, session);

    expect(undone).toEqual({
      success: true,
      removed: { memories: 0, chats: 2, projects: 1 },
      kept: { chats: [{ id, title }], projects: [{ id: "project-0", name: "Garden" }] }
    });
    expect(listSessions().map((meta) => meta.id)).toEqual([id]);
    expect(projects.map((project) => project.name)).toEqual(["Garden"]);
    expect(readImportLedger(configDir)).toEqual([]);
  });

  it("decides the same from a ledger without file digests and names the last project", async () => {
    const { configDir, deps, session, batchId, projects, chatId } = await importGarden();
    const [record] = readImportLedger(configDir);
    putImportBatch(configDir, {
      ...record!,
      projects: record!.projects.map(({ id, root }) => ({ id, root }))
    });
    const id = chatId("Beans");
    await continueChat(id);
    fs.writeFileSync(path.join(projects[1]!.rootPath, "notes.md"), "Water on Sunday.");

    const undone = await undoImport(deps, batchId, session);

    expect(undone).toEqual({
      success: true,
      removed: { memories: 0, chats: 2, projects: 0 },
      kept: {
        chats: [{ id, title: "Beans" }],
        projects: [
          { id: "project-0", name: "Garden" },
          { id: "project-1", name: "Claude" }
        ]
      }
    });
  });
});
