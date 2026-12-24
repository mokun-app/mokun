/** A memory the user deleted for good does not come back with a merge restore. */
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import { MemoryStore } from "../memory/memory-store.js";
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

function remember(store: MemoryStore, topic: string, workspaceHash = "ws") {
  return store.create({
    workspaceHash,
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

async function zipOf(configDir: string): Promise<string> {
  const zip = path.join(await makeTempDir("mokun-consent-zip-"), "backup.zip");
  await exportMokunBackup({ configDir, destinationPath: zip });
  return zip;
}

function deletionList(configDir: string): Array<Record<string, unknown>> {
  const store = openStore(configDir);
  const db = (store as unknown as { db: import("node:sqlite").DatabaseSync }).db;
  return db.prepare("SELECT * FROM deleted_memory_ids").all() as Array<Record<string, unknown>>;
}

describe("merge restore and deleted memories", () => {
  it("does not bring back a memory deleted for good, and merges the others", async () => {
    const configDir = await makeTempDir("mokun-gone-");
    const live = openStore(configDir);
    const single = remember(live, "single");
    const older = remember(live, "older-version");
    const newer = remember(live, "newer-version");
    live.markSuperseded(older.id, newer.id);
    const purged = remember(live, "purged");
    remember(live, "project-wide", "ws-forgotten");
    remember(live, "kept");
    const zip = await zipOf(configDir);

    live.hardDelete(single.id);
    live.hardDelete(newer.id);
    live.softDelete(purged.id);
    live.purgeTombstones();
    live.hardDeleteWorkspace("ws-forgotten");
    await importMokunBackup({ configDir, archivePath: zip, mode: "merge" });

    expect(topics(live)).toEqual(["kept"]);
    expect([single, older, newer, purged].map((m) => live.getById(m.id))).toEqual([
      undefined,
      undefined,
      undefined,
      undefined
    ]);
    expect(live.getAllForWorkspace("ws-forgotten")).toEqual([]);
    const rows = deletionList(configDir);
    expect(rows).toHaveLength(5);
    expect(rows.every((row) => Object.keys(row).join() === "id")).toBe(true);
  });

  it("carries the list to another machine inside the backup", async () => {
    const firstDir = await makeTempDir("mokun-gone-a-");
    const first = openStore(firstDir);
    const gone = remember(first, "gone");
    remember(first, "stays");
    const before = await zipOf(firstDir);
    first.hardDelete(gone.id);
    const after = await zipOf(firstDir);

    const otherDir = await makeTempDir("mokun-gone-b-");
    await importMokunBackup({ configDir: otherDir, archivePath: after, mode: "replace" });
    await importMokunBackup({ configDir: otherDir, archivePath: before, mode: "merge" });

    expect(topics(openStore(otherDir))).toEqual(["stays"]);
  });

  it("a replace restore goes back to the backup's memories and its list", async () => {
    const configDir = await makeTempDir("mokun-gone-r-");
    const live = openStore(configDir);
    const gone = remember(live, "gone");
    const zip = await zipOf(configDir);
    live.hardDelete(gone.id);

    await importMokunBackup({ configDir, archivePath: zip, mode: "replace" });

    expect(topics(live)).toEqual(["gone"]);
    expect(deletionList(configDir)).toEqual([]);
  });
});
