/** A restore does not bring back access to folders outside a project's own. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import { defaultSettings } from "../agent/theme.js";
import { sessionDbPathFor, openSessionDbFile } from "../agent/session-db.js";
import {
  confirmRestoredGrants,
  dropRestoredGrants
} from "../ipc/processors/restored-grant-actions.js";
import type { IpcServerDeps } from "../ipc/ipc-server-deps.js";
import { loadAllowedPathEntries, saveAllowedPathEntries } from "../permissions/path-allowlist.js";
import { undoMokunRestore } from "./backup-restore.js";
import { exportMokunBackup, importMokunBackup } from "./mokun-backup.js";
import { listPendingFolderGrants } from "./restored-grant-store.js";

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
