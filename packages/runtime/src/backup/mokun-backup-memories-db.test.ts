/**
 * The memory database in a backup: a snapshot out, SQLite's own locking in —
 * never db/-wal/-shm copied as three files over a database another handle has open.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import { MemoryStore } from "../memory/memory-store.js";
import { MEMORIES_TABLE_BODY } from "../memory/memory-store-schema.js";
import { shouldSkipBackupExport } from "./backup-include.js";
import { exportMokunBackup, importMokunBackup } from "./mokun-backup.js";

const stores: MemoryStore[] = [];

afterEach(() => {
  for (const store of stores.splice(0)) store.close();
});

function openStore(configDir: string): MemoryStore {
  const store = new MemoryStore({ dbPath: path.join(configDir, "memories.db") });
  stores.push(store);
  return store;
}

function remember(store: MemoryStore, topic: string): void {
  store.create({
    workspaceHash: "ws",
    sessionId: "s",
    category: "fact",
    topic,
    content: `note about ${topic}`
  });
}

function topics(store: MemoryStore): string[] {
  return store
    .list({ workspaceHash: "ws" })
    .map((record) => record.topic)
    .sort();
}

/** A backup zip of a data folder whose memory store holds `topicNames` (store left open, WAL live). */
async function backupWithMemories(topicNames: string[]): Promise<string> {
  const configDir = await makeTempDir("mokun-memory-src-");
  const store = openStore(configDir);
  for (const topic of topicNames) remember(store, topic);
  const zip = path.join(await makeTempDir("mokun-memory-zip-"), "backup.zip");
  await exportMokunBackup({ configDir, destinationPath: zip });
  return zip;
}

describe("memory database in a backup", () => {
  it("exports one consistent snapshot, not the live db/-wal/-shm files", async () => {
    const zip = await backupWithMemories(["alpha", "beta"]);
    const listing = execFileSync("unzip", ["-Z", "-1", zip], { encoding: "utf8" });
    expect(listing).toContain("memories.db\n");
    expect(listing).not.toContain("memories.db-wal");
    expect(listing).not.toContain("memories.db-shm");

    const extract = await makeTempDir("mokun-memory-peek-");
    execFileSync("unzip", ["-oq", zip, "-d", extract]);
    const db = new DatabaseSync(path.join(extract, "memories.db"), { readOnly: true });
    try {
      expect(db.prepare("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
    } finally {
      db.close();
    }
    expect(topics(openStore(extract))).toEqual(["alpha", "beta"]);
  });

  it("replace swaps the contents under a handle that stays open, and keeps the old ones aside", async () => {
    const zip = await backupWithMemories(["from-backup"]);
    const configDir = await makeTempDir("mokun-memory-dst-");
    const live = openStore(configDir);
    remember(live, "local-only");

    await importMokunBackup({ configDir, archivePath: zip, mode: "replace" });

    expect(topics(live)).toEqual(["from-backup"]);
    remember(live, "written-after");
    expect(topics(live)).toEqual(["from-backup", "written-after"]);
    expect(statSync(path.join(configDir, "memories.db")).mode & 0o077).toBe(0);

    const aside = readdirSync(configDir).find((name) => name.startsWith("memories.db.bak-"));
    expect(aside).toBeDefined();
    const keptDir = await makeTempDir("mokun-memory-kept-");
    copyFileSync(path.join(configDir, aside!), path.join(keptDir, "memories.db"));
    expect(topics(openStore(keptDir))).toEqual(["local-only"]);
  });

  it("replace waits for a peer's write lock instead of failing", async () => {
    const zip = await backupWithMemories(["from-backup"]);
    const configDir = await makeTempDir("mokun-memory-dst-");
    const live = openStore(configDir);
    remember(live, "local-only");
    const peer = new DatabaseSync(path.join(configDir, "memories.db"));
    peer.exec("BEGIN IMMEDIATE");
    const release = setTimeout(() => peer.exec("COMMIT"), 150);
    try {
      await importMokunBackup({ configDir, archivePath: zip, mode: "replace" });
    } finally {
      clearTimeout(release);
      peer.close();
    }
    expect(topics(live)).toEqual(["from-backup"]);
  });

  it("merge adds to a local database and creates a missing one", async () => {
    const zip = await backupWithMemories(["from-backup"]);
    const withLocal = await makeTempDir("mokun-memory-dst-");
    const local = openStore(withLocal);
    remember(local, "local-only");
    const merged = await importMokunBackup({
      configDir: withLocal,
      archivePath: zip,
      mode: "merge"
    });
    expect(merged.memoryDb).toBe("restored");
    expect(topics(local)).toEqual(["from-backup", "local-only"]);

    const empty = await makeTempDir("mokun-memory-dst-");
    const created = await importMokunBackup({ configDir: empty, archivePath: zip, mode: "merge" });
    expect(created.memoryDb).toBe("restored");
    expect(topics(openStore(empty))).toEqual(["from-backup"]);
  });

  it("reports a backup without a memory database", async () => {
    const source = await makeTempDir("mokun-memory-none-");
    mkdirSync(path.join(source, "skills"), { recursive: true });
    writeFileSync(path.join(source, "skills", "note.txt"), "invented note");
    const zip = path.join(await makeTempDir("mokun-memory-zip-"), "backup.zip");
    await exportMokunBackup({ configDir: source, destinationPath: zip });
    const target = await makeTempDir("mokun-memory-dst-");
    const result = await importMokunBackup({ configDir: target, archivePath: zip, mode: "merge" });
    expect(result.memoryDb).toBe("not-in-archive");
  });

  it("keeps only the newest aside copy and never exports or restores it", async () => {
    const zip = await backupWithMemories(["from-backup"]);
    const configDir = await makeTempDir("mokun-memory-dst-");
    const live = openStore(configDir);
    remember(live, "local-only");
    await importMokunBackup({ configDir, archivePath: zip, mode: "replace" });
    await new Promise((resolve) => setTimeout(resolve, 5));
    remember(live, "second-local");
    await importMokunBackup({ configDir, archivePath: zip, mode: "replace" });

    const asides = () =>
      readdirSync(configDir).filter((name) => name.startsWith("memories.db.bak-"));
    expect(asides()).toHaveLength(1);

    const exported = path.join(await makeTempDir("mokun-memory-zip-"), "again.zip");
    await exportMokunBackup({ configDir, destinationPath: exported });
    expect(execFileSync("unzip", ["-Z", "-1", exported], { encoding: "utf8" })).not.toContain(
      ".bak-"
    );
    expect(shouldSkipBackupExport(asides()[0]!)).toBe(true);
  });

  it("refuses an unversioned snapshot with a clear message and changes nothing", async () => {
    const source = await makeTempDir("mokun-memory-legacy-");
    const legacy = new DatabaseSync(path.join(source, "memories.db"));
    legacy.exec(`CREATE TABLE memories ${MEMORIES_TABLE_BODY};`);
    legacy
      .prepare(
        `INSERT INTO memories (id, workspace_hash, session_id, category, topic, content, confidence,
           source, last_validated_at, created_at, tags, session_id_ref)
         VALUES ('legacy-1', 'ws', 's', 'fact', 'legacy-topic', 'invented', 0.9, 'user', 1, 1, '[]', 's')`
      )
      .run();
    legacy.close();
    const zip = path.join(await makeTempDir("mokun-memory-zip-"), "legacy.zip");
    await exportMokunBackup({ configDir: source, destinationPath: zip });

    const configDir = await makeTempDir("mokun-memory-dst-");
    const live = openStore(configDir);
    remember(live, "local-only");
    await expect(
      importMokunBackup({ configDir, archivePath: zip, mode: "replace" })
    ).rejects.toThrow(/older Mokun release.*nothing was changed/);

    expect(topics(live)).toEqual(["local-only"]);
    expect(readdirSync(configDir).filter((name) => name.startsWith("memories.db.bak-"))).toEqual(
      []
    );
  });

  it("drops the live store's cached embeddings when a restore swaps the contents", async () => {
    const sourceDir = await makeTempDir("mokun-memory-src-");
    const source = openStore(sourceDir);
    remember(source, "from-backup");
    const incoming = source.list({ workspaceHash: "ws" })[0]!;
    source.storeEmbedding(incoming.id, "model-x", [1, 0]);
    const zip = path.join(await makeTempDir("mokun-memory-zip-"), "backup.zip");
    await exportMokunBackup({ configDir: sourceDir, destinationPath: zip });

    const configDir = await makeTempDir("mokun-memory-dst-");
    const live = openStore(configDir);
    remember(live, "local-only");
    const local = live.list({ workspaceHash: "ws" })[0]!;
    live.storeEmbedding(local.id, "model-x", [0, 1]);
    expect(
      (await live.loadEmbeddingsForWorkspaces("model-x", ["ws"])).map((e) => e.memoryId)
    ).toEqual([local.id]);

    await importMokunBackup({ configDir, archivePath: zip, mode: "replace" });

    expect(
      (await live.loadEmbeddingsForWorkspaces("model-x", ["ws"])).map((e) => e.memoryId)
    ).toEqual([incoming.id]);
  });
});
