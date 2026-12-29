/** A restore does not bring back access to folders outside a project's own. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import { defaultSettings } from "../settings/default-settings.js";
import { sessionDbPathFor, openSessionDbFile } from "../sessions/session-db.js";
import {
  confirmRestoredGrants,
  dropRestoredGrants,
  keepingRestoredGrants
} from "../ipc/processors/restored-grant-actions.js";
import type { IpcServerDeps } from "../ipc/ipc-server-deps.js";
import { loadAllowedPathEntries, saveAllowedPathEntries } from "../permissions/path-allowlist.js";
import { undoMokunRestore } from "./backup-restore-journal.js";
import { exportMokunBackup, importMokunBackup } from "./mokun-backup.js";
import { listPendingFolderGrants } from "./restored-grant-withhold.js";

async function zipOf(configDir: string): Promise<string> {
  const zip = path.join(await makeTempDir("mokun-consent-zip-"), "backup.zip");
  await exportMokunBackup({ configDir, destinationPath: zip });
  return zip;
}

interface Fixture {
  configDir: string;
  outside: string;
  work: string;
}

const projectRoot = (configDir: string, id: string) =>
  path.join(configDir, "Chat Projects", "Projects", id);

/** A data folder with one project and one chat, both reaching outside folders. */
async function withGrants(): Promise<Fixture> {
  const configDir = await makeTempDir("mokun-grant-src-");
  const outside = await makeTempDir("mokun-grant-ref-");
  const work = await makeTempDir("mokun-grant-work-");
  writeProject(configDir, outside, work);
  saveAllowedPathEntries(configDir, [{ pathPrefix: outside, access: "write" }]);
  const db = openSessionDbFile(sessionDbPathFor(path.join(configDir, "sessions")));
  const record = {
    id: "chat-1",
    settings: defaultSettings,
    createdAt: 1,
    updatedAt: 1,
    workspaceRoot: projectRoot(configDir, "garden"),
    workingFolder: work
  };
  db.prepare(
    `INSERT INTO sessions (id, title, workspace_root, created_at, updated_at, message_count,
       byte_size, rev, activity_hashes, record_json)
     VALUES ('chat-1', 'Seed order', ?, 1, 1, 0, 0, 1, '[]', ?)`
  ).run(record.workspaceRoot, JSON.stringify(record));
  db.close();
  return { configDir, outside, work };
}

function writeProject(configDir: string, outside: string, work: string): void {
  const root = projectRoot(configDir, "garden");
  mkdirSync(path.join(root, "notes"), { recursive: true });
  const readOnlyPaths = [
    { path: outside, label: "Seed lists" },
    { path: path.join(root, "notes"), label: "Own notes" }
  ];
  const record = { id: "garden", name: "Garden plan", rootPath: root, readOnlyPaths };
  writeFileSync(path.join(root, ".mokun-chat-project.json"), JSON.stringify(record));
  writeFileSync(
    path.join(configDir, "Chat Projects", "index.json"),
    JSON.stringify({
      schemaVersion: 4,
      projects: [{ ...record, workingFolder: { path: work, label: "work", createdAt: 1 } }]
    })
  );
}

interface Restored {
  projects: Array<{ readOnlyPaths: Array<{ path: string }>; workingFolder?: { path: string } }>;
}

const readIndex = (configDir: string): Restored =>
  JSON.parse(readFileSync(path.join(configDir, "Chat Projects", "index.json"), "utf8")) as Restored;

const readOnlyOf = (configDir: string): string[] =>
  (
    JSON.parse(
      readFileSync(path.join(projectRoot(configDir, "garden"), ".mokun-chat-project.json"), "utf8")
    ) as { readOnlyPaths: Array<{ path: string }> }
  ).readOnlyPaths.map((entry) => entry.path);

function chatFolder(configDir: string): string | undefined {
  const db = openSessionDbFile(sessionDbPathFor(path.join(configDir, "sessions")));
  const row = db.prepare("SELECT record_json FROM sessions WHERE id = 'chat-1'").get() as {
    record_json: string;
  };
  db.close();
  return (JSON.parse(row.record_json) as { workingFolder?: string }).workingFolder;
}

/** The project calls the confirm uses, writing the manifest like the settings do. */
function projectDeps(configDir: string, calls: string[]): IpcServerDeps {
  return {
    attachChatProjectReadOnlyPath: (input: { id: string; path: string }) => {
      const file = path.join(projectRoot(configDir, input.id), ".mokun-chat-project.json");
      const manifest = JSON.parse(readFileSync(file, "utf8")) as { readOnlyPaths: unknown[] };
      manifest.readOnlyPaths.push({ path: input.path });
      writeFileSync(file, JSON.stringify(manifest));
      return { success: true };
    },
    setChatProjectWorkingFolder: (input: { id: string; path: string | null }) => {
      calls.push(`${input.id}:${input.path}`);
      return { success: true, path: input.path };
    }
  } as unknown as IpcServerDeps;
}

describe.each(["merge", "replace"] as const)("%s restore and folder grants", (mode) => {
  it("holds outside folders back until they are confirmed", async () => {
    const source = await withGrants();
    const zip = await zipOf(source.configDir);
    const configDir = await makeTempDir("mokun-grant-dst-");

    const result = await importMokunBackup({ configDir, archivePath: zip, mode });

    // The source machine's project folder is not this project's folder here.
    const sourceNotes = path.join(projectRoot(source.configDir, "garden"), "notes");
    const index = readIndex(configDir).projects[0]!;
    expect(index.workingFolder).toBeUndefined();
    expect(index.readOnlyPaths.map((entry) => entry.path)).not.toContain(source.outside);
    expect(readOnlyOf(configDir)).not.toContain(source.outside);
    expect(chatFolder(configDir)).toBeUndefined();
    expect(loadAllowedPathEntries(configDir)).toEqual([]);
    expect(
      result.pendingFolderGrants.map((g) => [g.kind, g.ownerType, g.ownerName, g.path]).sort()
    ).toEqual(
      [
        ["allowed-path", "app", undefined, source.outside],
        ["read-only", "project", "Garden plan", source.outside],
        ["read-only", "project", "Garden plan", sourceNotes],
        ["working-folder", "chat", "Seed order", source.work],
        ["working-folder", "project", "Garden plan", source.work]
      ].sort()
    );
    const calls: string[] = [];
    const confirmed = confirmRestoredGrants(projectDeps(configDir, calls), configDir, undefined);

    expect(confirmed.failed).toEqual([]);
    expect(confirmed.grants).toEqual([]);
    expect(readOnlyOf(configDir)).toContain(source.outside);
    expect(chatFolder(configDir)).toBe(source.work);
    expect(calls).toEqual([`garden:${source.work}`]);
    expect(loadAllowedPathEntries(configDir).map((entry) => entry.pathPrefix)).toEqual([
      source.outside
    ]);
  });
});

describe("grants this machine already had", () => {
  it("stay active through a replace restore", async () => {
    const source = await withGrants();
    const zip = await zipOf(source.configDir);

    const result = await importMokunBackup({
      configDir: source.configDir,
      archivePath: zip,
      mode: "replace"
    });

    expect(result.pendingFolderGrants).toEqual([]);
    expect(readOnlyOf(source.configDir)).toEqual([
      source.outside,
      path.join(projectRoot(source.configDir, "garden"), "notes")
    ]);
    expect(readIndex(source.configDir).projects[0]!.workingFolder?.path).toBe(source.work);
    expect(chatFolder(source.configDir)).toBe(source.work);
  });

  it("can be dropped, and an undone restore leaves no list behind", async () => {
    const zip = await zipOf((await withGrants()).configDir);
    const configDir = await makeTempDir("mokun-grant-drop-");
    await importMokunBackup({ configDir, archivePath: zip, mode: "merge" });

    const [first] = listPendingFolderGrants(configDir);
    const left = dropRestoredGrants(configDir, [first!.id]).grants;
    expect(left).toHaveLength(4);
    expect(dropRestoredGrants(configDir, undefined).grants).toEqual([]);

    await importMokunBackup({ configDir, archivePath: zip, mode: "replace" });
    await undoMokunRestore(configDir);
    expect(listPendingFolderGrants(configDir)).toEqual([]);
  });
});

async function restoredElsewhere(): Promise<Fixture & { source: Fixture }> {
  const source = await withGrants();
  const configDir = await makeTempDir("mokun-grant-after-");
  await importMokunBackup({ configDir, archivePath: await zipOf(source.configDir), mode: "merge" });
  return { ...source, configDir, source };
}

function setProjectFolder(configDir: string, folder: string | null): { success: boolean } {
  const file = path.join(configDir, "Chat Projects", "index.json");
  const index = JSON.parse(readFileSync(file, "utf8")) as { projects: object[] };
  index.projects[0] = {
    ...index.projects[0],
    workingFolder: folder ? { path: folder, label: "picked", createdAt: 2 } : undefined
  };
  writeFileSync(file, JSON.stringify(index));
  return { success: true };
}

const projectFolderWaits = (configDir: string) =>
  listPendingFolderGrants(configDir).filter(
    (g) => g.kind === "working-folder" && g.ownerType === "project"
  );

describe("folders the user changes after a restore", () => {
  it("does not replace a project folder picked since", async () => {
    const { configDir, work } = await restoredElsewhere();
    const picked = await makeTempDir("mokun-grant-picked-");
    setProjectFolder(configDir, picked);
    const calls: string[] = [];
    const [held] = projectFolderWaits(configDir);

    const result = confirmRestoredGrants(projectDeps(configDir, calls), configDir, [held!.id]);

    expect(calls).toEqual([]);
    expect(result.failed).toEqual([
      {
        id: held!.id,
        code: "folder_changed",
        error: "That project has another working folder now."
      }
    ]);
    expect(result.grants.map((g) => g.id)).toContain(held!.id);
    expect(readIndex(configDir).projects[0]!.workingFolder?.path).toBe(picked);
    expect(picked).not.toBe(work);
  });

  it.each(["another", "none"])("forgets the held folder when the user sets %s", async (choice) => {
    const { configDir } = await restoredElsewhere();
    const folder = choice === "none" ? null : await makeTempDir("mokun-grant-picked-");
    const deps = { configDir } as IpcServerDeps;

    await keepingRestoredGrants(deps, "setChatProjectWorkingFolder", { id: "garden" }, () =>
      setProjectFolder(configDir, folder)
    );

    expect(projectFolderWaits(configDir)).toEqual([]);
  });

  it("forgets a folder granted by hand, also once it is removed again", async () => {
    const { configDir, outside } = await restoredElsewhere();
    const deps = { configDir } as IpcServerDeps;
    const manifest = path.join(projectRoot(configDir, "garden"), ".mokun-chat-project.json");
    const readOnly = () =>
      listPendingFolderGrants(configDir).filter(
        (g) => g.kind === "read-only" && g.path === outside
      );
    const write = (readOnlyPaths: unknown[]) => () => {
      const record = JSON.parse(readFileSync(manifest, "utf8")) as object;
      writeFileSync(manifest, JSON.stringify({ ...record, readOnlyPaths }));
      return { success: true };
    };
    expect(readOnly()).toHaveLength(1);

    const id = { id: "garden" };
    await keepingRestoredGrants(
      deps,
      "attachChatProjectReadOnlyPath",
      id,
      write([{ path: outside }])
    );
    await keepingRestoredGrants(deps, "removeChatProjectReadOnlyPath", id, write([]));

    expect(readOnly()).toEqual([]);
  });

  it("still holds back writing where only reading was remembered", async () => {
    const source = await withGrants();
    const configDir = await makeTempDir("mokun-grant-read-");
    saveAllowedPathEntries(configDir, [{ pathPrefix: source.outside, access: "read" }]);

    const result = await importMokunBackup({
      configDir,
      archivePath: await zipOf(source.configDir),
      mode: "replace"
    });

    expect(loadAllowedPathEntries(configDir).filter((e) => e.access === "write")).toEqual([]);
    expect(result.pendingFolderGrants.map((g) => g.kind)).toContain("allowed-path");
  });
});

function damageChat(configDir: string): void {
  const db = openSessionDbFile(sessionDbPathFor(path.join(configDir, "sessions")));
  db.prepare("UPDATE sessions SET record_json = '{broken' WHERE id = 'chat-1'").run();
  db.close();
}

describe("a damaged chat record", () => {
  it("here does not stop a restore", async () => {
    const source = await withGrants();
    const zip = await zipOf(source.configDir);
    damageChat(source.configDir);

    const result = await importMokunBackup({
      configDir: source.configDir,
      archivePath: zip,
      mode: "replace"
    });

    expect(chatFolder(source.configDir)).toBeUndefined();
    expect(result.pendingFolderGrants.map((g) => [g.ownerType, g.path])).toContainEqual([
      "chat",
      source.work
    ]);
  });

  it("in the backup stays out and keeps the chat of this machine", async () => {
    const source = await withGrants();
    damageChat(source.configDir);
    const zip = await zipOf(source.configDir);
    const target = await withGrants();

    const result = await importMokunBackup({
      configDir: target.configDir,
      archivePath: zip,
      mode: "replace"
    });

    expect(chatFolder(target.configDir)).toBe(target.work);
    expect(result.unreadableChats).toBe(1);
  });
});

describe("restoring a chat's approval mode", () => {
  /** A data folder whose one chat has `approvalMode`, brought back into an empty one. */
  async function restoredMode(approvalMode: string): Promise<unknown> {
    const source = await makeTempDir("mokun-mode-src-");
    const target = await makeTempDir("mokun-mode-dst-");
    const db = openSessionDbFile(sessionDbPathFor(path.join(source, "sessions")));
    const record = { settings: defaultSettings, approvalMode };
    db.prepare(
      `INSERT INTO sessions (id, title, workspace_root, created_at, updated_at, message_count,
         byte_size, rev, activity_hashes, record_json)
       VALUES ('chat-1', 'Seed order', ?, 1, 1, 0, 0, 1, '[]', ?)`
    ).run(projectRoot(source, "garden"), JSON.stringify(record));
    db.close();
    await importMokunBackup({ configDir: target, archivePath: await zipOf(source), mode: "merge" });
    const restored = openSessionDbFile(sessionDbPathFor(path.join(target, "sessions")));
    try {
      const row = restored.prepare("SELECT record_json FROM sessions WHERE id = 'chat-1'").get();
      return (JSON.parse((row as { record_json: string }).record_json) as { approvalMode?: string })
        .approvalMode;
    } finally {
      restored.close();
    }
  }

  it("leaves out only the mode that runs actions without asking", async () => {
    expect(await restoredMode("ask")).toBe("ask");
    expect(await restoredMode("full-auto")).toBeUndefined();
  });
});
