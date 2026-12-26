/**
 * What a merge restore brings onto a machine that already runs Mokun, and how
 * databases other than chats and memories travel.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import { MemoryStore } from "../memory/memory-store.js";
import { undoMokunRestore } from "./backup-restore-journal.js";
import { exportMokunBackup, importMokunBackup } from "./mokun-backup.js";

const open: Array<{ close(): void }> = [];

afterEach(() => {
  for (const handle of open.splice(0)) handle.close();
});

function openStore(configDir: string): MemoryStore {
  const store = new MemoryStore({ dbPath: path.join(configDir, "memories.db") });
  open.push(store);
  return store;
}

function remember(store: MemoryStore, topic: string) {
  return store.create({
    workspaceHash: "ws",
    sessionId: "s",
    category: "fact",
    topic,
    content: `note about ${topic}`
  });
}

const topics = (store: MemoryStore): string[] =>
  store
    .list({ workspaceHash: "ws" })
    .map((record) => record.topic)
    .sort();

async function zipOf(configDir: string, password?: string): Promise<string> {
  const zip = path.join(await makeTempDir("mokun-merge-zip-"), "backup.zip");
  await exportMokunBackup({
    configDir,
    destinationPath: zip,
    ...(password ? { password } : {})
  });
  return zip;
}

const listing = (zip: string): string[] =>
  execFileSync("unzip", ["-Z", "-1", zip], { encoding: "utf8" }).split("\n").filter(Boolean);

function writeIndex(configDir: string, index: unknown): void {
  mkdirSync(path.join(configDir, "Chat Projects"), { recursive: true });
  writeFileSync(path.join(configDir, "Chat Projects", "index.json"), JSON.stringify(index));
}

const readIndex = (configDir: string) =>
  JSON.parse(readFileSync(path.join(configDir, "Chat Projects", "index.json"), "utf8")) as {
    projects: Array<{ id: string; name: string; rootPath: string }>;
    projectOrder?: string[];
    deletedProjectIds?: string[];
  };

const project = (configDir: string, id: string, name: string) => ({
  id,
  name,
  rootPath: path.join(configDir, "Chat Projects", "Projects", id)
});

describe("merge restore", () => {
  it("adds the archive's memories to the local ones and keeps the local version of a record", async () => {
    const sourceDir = await makeTempDir("mokun-merge-src-");
    const source = openStore(sourceDir);
    const shared = remember(source, "shared");
    remember(source, "from-backup");
    const zip = await zipOf(sourceDir);

    const configDir = await makeTempDir("mokun-merge-dst-");
    await importMokunBackup({ configDir, archivePath: zip, mode: "merge" });
    const live = openStore(configDir);
    live.update({ id: shared.id, content: "edited here" });
    remember(live, "local-only");
    const again = await importMokunBackup({ configDir, archivePath: zip, mode: "merge" });

    expect(topics(live)).toEqual(["from-backup", "local-only", "shared"]);
    expect(live.getById(shared.id)?.content).toBe("edited here");
    expect(again.memoryDb).toBe("kept-local");
  });

  it("leaves a memory removed or replaced here as it is, and adds one never seen", async () => {
    const sourceDir = await makeTempDir("mokun-merge-src-");
    const source = openStore(sourceDir);
    const removed = remember(source, "removed");
    const replaced = remember(source, "replaced");
    const configDir = await makeTempDir("mokun-merge-dst-");
    await importMokunBackup({ configDir, archivePath: await zipOf(sourceDir), mode: "merge" });
    const live = openStore(configDir);
    live.softDelete(removed.id);
    live.markSuperseded(replaced.id, remember(live, "successor").id);
    remember(source, "new-elsewhere");

    const result = await importMokunBackup({
      configDir,
      archivePath: await zipOf(sourceDir),
      mode: "merge"
    });

    expect(result.memoryDb).toBe("restored");
    expect(topics(live)).toEqual(["new-elsewhere", "successor"]);
    expect([removed, replaced].map((record) => live.getById(record.id)?.state)).toEqual([
      "deleted",
      "superseded"
    ]);
  });

  it("merges into the empty database a first start leaves behind", async () => {
    const sourceDir = await makeTempDir("mokun-merge-src-");
    const source = openStore(sourceDir);
    const old = remember(source, "editor");
    const next = remember(source, "editor-new");
    source.markSuperseded(old.id, next.id);
    source.storeEmbedding(next.id, "model-x", [1, 0]);
    const zip = await zipOf(sourceDir);

    const configDir = await makeTempDir("mokun-merge-dst-");
    const live = openStore(configDir);
    const result = await importMokunBackup({ configDir, archivePath: zip, mode: "merge" });

    expect(result.memoryDb).toBe("restored");
    expect(topics(live)).toEqual(["editor-new"]);
    expect(live.replacedBy(next.id, 5).map((record) => record.id)).toEqual([old.id]);
    expect(
      (await live.loadEmbeddingsForWorkspaces("model-x", ["ws"])).map((e) => e.memoryId)
    ).toEqual([next.id]);
    expect(live.search({ workspaceHash: "ws", searchTerm: "editor" }).length).toBeGreaterThan(0);
  });

  it("adds the archive's projects to the index, at this machine's folders", async () => {
    const sourceDir = await makeTempDir("mokun-merge-src-");
    writeIndex(sourceDir, {
      schemaVersion: 4,
      projects: [
        project(sourceDir, "garden", "Garden plan"),
        project(sourceDir, "default-chat", "Renamed elsewhere")
      ],
      projectOrder: ["garden", "default-chat"]
    });
    mkdirSync(path.join(sourceDir, "Chat Projects", "Projects", "garden"), { recursive: true });
    writeFileSync(
      path.join(sourceDir, "Chat Projects", "Projects", "garden", "notes.txt"),
      "invented"
    );
    const zip = await zipOf(sourceDir);

    const configDir = await makeTempDir("mokun-merge-dst-");
    writeIndex(configDir, {
      schemaVersion: 4,
      projects: [project(configDir, "default-chat", "Mokun Chat")],
      deletedProjectIds: ["garden"]
    });
    await importMokunBackup({ configDir, archivePath: zip, mode: "merge" });

    const index = readIndex(configDir);
    expect(index.projects.map((entry) => entry.name)).toEqual(["Mokun Chat", "Garden plan"]);
    expect(index.projects[1]!.rootPath).toBe(project(configDir, "garden", "").rootPath);
    expect(index.deletedProjectIds).toEqual([]);
  });
});

function ledger(file: string, rows: string[]): DatabaseSync {
  mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS runs (name TEXT);");
  for (const row of rows) db.prepare("INSERT INTO runs VALUES (?)").run(row);
  return db;
}

const runs = (db: DatabaseSync): string[] =>
  (db.prepare("SELECT name FROM runs ORDER BY name").all() as Array<{ name: string }>).map(
    (row) => row.name
  );

describe("other databases in a backup", () => {
  async function backupWithLedger(): Promise<string> {
    const sourceDir = await makeTempDir("mokun-db-src-");
    // Left open, so the rows sit in the WAL.
    open.push(ledger(path.join(sourceDir, "agent-runs", "ledger.db"), ["archived"]));
    return zipOf(sourceDir);
  }

  it("archives one snapshot per database and no knowledge index", async () => {
    const sourceDir = await makeTempDir("mokun-db-src-");
    open.push(ledger(path.join(sourceDir, "agent-runs", "ledger.db"), ["archived"]));
    const index = path.join("knowledge-fallback", "abc", "project-knowledge.db");
    open.push(ledger(path.join(sourceDir, index), ["derived"]));
    const names = listing(await zipOf(sourceDir));

    expect(names).toContain("agent-runs/ledger.db");
    expect(names.filter((name) => /-(wal|shm)$/.test(name))).toEqual([]);
    expect(names.filter((name) => name.includes("project-knowledge"))).toEqual([]);
  });

  it("merge keeps a local database untouched", async () => {
    const zip = await backupWithLedger();
    const configDir = await makeTempDir("mokun-db-dst-");
    const file = path.join(configDir, "agent-runs", "ledger.db");
    ledger(file, ["local"]).close();

    await importMokunBackup({ configDir, archivePath: zip, mode: "merge" });

    const db = new DatabaseSync(file);
    open.push(db);
    expect(runs(db)).toEqual(["local"]);
  });

  it("replace swaps the contents under an open handle, and the undo brings them back", async () => {
    const zip = await backupWithLedger();
    const configDir = await makeTempDir("mokun-db-dst-");
    const live = ledger(path.join(configDir, "agent-runs", "ledger.db"), ["local"]);
    open.push(live);

    await importMokunBackup({ configDir, archivePath: zip, mode: "replace" });
    expect(runs(live)).toEqual(["archived"]);

    await undoMokunRestore(configDir);
    expect(runs(live)).toEqual(["local"]);
  });
});
