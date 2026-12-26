import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { drainStorageEvents } from "../utils/sqlite-storage-events.js";
import { MEMORIES_TABLE_BODY } from "./memory-store-schema.js";
import { MemoryStore } from "./memory-store.js";

const sha = (file: string): string => createHash("sha256").update(readFileSync(file)).digest("hex");
const names = (dir: string): string[] => readdirSync(dir).sort();

function insertMemory(db: DatabaseSync, id: string, confidence = 0.9): void {
  db.prepare(
    `INSERT INTO memories (id, workspace_hash, session_id, category, topic, content, confidence,
       source, last_validated_at, created_at, tags, session_id_ref)
     VALUES (?, 'ws', 's', 'fact', ?, 'invented content', ?, 'user', 5, 5, '[]', 's')`
  ).run(id, `topic-${id}`, confidence);
}

const LEGACY_BODY = MEMORIES_TABLE_BODY.replace(", 'preference'", "");
const LEGACY_NO_LIFECYCLE_BODY = MEMORIES_TABLE_BODY.replace(
  /\n {2}state TEXT[^\n]*\n {2}deleted_at INTEGER,/,
  ""
);

let dir: string;
beforeEach(() => {
  dir = makeTempDirSync("mokun-memory-integrity-");
  drainStorageEvents();
});
afterEach(() => {
  drainStorageEvents();
});

describe("the memory database", () => {
  it("is stamped with a version and recognizes a fresh file", () => {
    const file = path.join(dir, "memories.db");
    new MemoryStore({ dbPath: file }).close();
    const raw = new DatabaseSync(file);
    expect(raw.prepare("PRAGMA user_version").get()).toEqual({ user_version: 1 });
    raw.close();
    expect(drainStorageEvents()).toEqual([]);
  });

  it.each([
    ["a table from before the preference category", LEGACY_BODY],
    ["a table without lifecycle columns", LEGACY_NO_LIFECYCLE_BODY]
  ])("recognises %s, reports it and leaves the file as it is", (_name, body) => {
    const file = path.join(dir, "memories.db");
    const old = new DatabaseSync(file);
    old.exec(`CREATE TABLE memories ${body};`);
    insertMemory(old, "one");
    old.exec("PRAGMA wal_checkpoint(TRUNCATE);");
    old.close();
    const before = sha(file);
    const listing = names(dir);

    expect(() => new MemoryStore({ dbPath: file })).toThrow(/no longer reads/);

    expect(sha(file)).toBe(before);
    expect(names(dir)).toEqual(listing);
    expect(drainStorageEvents()).toMatchObject([
      { kind: "database_migration_failed", database: "memories.db" }
    ]);
  });

  it("treats a file whose setup died after the version stamp as a fresh one", () => {
    const file = path.join(dir, "memories.db");
    const half = new DatabaseSync(file);
    half.exec("PRAGMA user_version = 1;");
    half.close();

    const store = new MemoryStore({ dbPath: file });
    store.create({
      workspaceHash: "ws",
      sessionId: "s",
      category: "preference",
      topic: "t",
      content: "accepted"
    });
    store.close();
    expect(drainStorageEvents()).toEqual([]);
  });

  it("opens a newer memory database read-only and leaves it untouched", () => {
    const file = path.join(dir, "memories.db");
    new MemoryStore({ dbPath: file }).close();
    const seed = new DatabaseSync(file);
    seed.exec("PRAGMA wal_checkpoint(TRUNCATE); PRAGMA user_version = 99;");
    insertMemory(seed, "theirs");
    seed.exec("PRAGMA wal_checkpoint(TRUNCATE);");
    seed.close();
    const before = sha(file);

    const store = new MemoryStore({ dbPath: file });
    expect(store.getById("theirs")).toBeDefined();
    expect(() =>
      store.create({
        workspaceHash: "ws",
        sessionId: "s",
        category: "fact",
        topic: "t",
        content: "blocked"
      })
    ).toThrow(/readonly/i);
    store.close();

    expect(sha(file)).toBe(before);
    expect(drainStorageEvents()).toEqual([
      { kind: "database_newer", database: "memories.db", found: 99, supported: 1 }
    ]);
  });

  it("sets a garbage memories.db aside and starts empty", () => {
    const file = path.join(dir, "memories.db");
    writeFileSync(file, "garbage ".repeat(500));
    const store = new MemoryStore({ dbPath: file });
    expect(store.list({ workspaceHash: "ws" })).toEqual([]);
    store.close();
    expect(names(dir).filter((n) => /^memories\.db\.corrupt-[0-9a-f-]+$/.test(n))).toHaveLength(1);
    expect(drainStorageEvents()).toMatchObject([{ kind: "database_set_aside", recovered: false }]);
  });
});
