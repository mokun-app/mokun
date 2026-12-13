import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { drainStorageEvents } from "../utils/sqlite-file.js";
import {
  initializeFts,
  migrateCategoryConstraint,
  migrateLifecycleState
} from "./memory-store-db-init.js";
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
/** A pre-"preference" table without the confidence range check, so a stored 5.0 cannot be rebuilt. */
const LEGACY_UNCHECKED_BODY = LEGACY_BODY.replace(
  "CHECK(confidence >= 0.0 AND confidence <= 1.0)",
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
    ["no preference category and no lifecycle columns", LEGACY_BODY, false],
    ["lifecycle columns but no preference category", LEGACY_BODY, true]
  ])("migrates a shape with %s, keeping every row", (_name, body, withLifecycle) => {
    const file = path.join(dir, "memories.db");
    const old = new DatabaseSync(file);
    old.exec(`CREATE TABLE memories ${body};`);
    if (withLifecycle) migrateLifecycleState(old);
    insertMemory(old, "one");
    insertMemory(old, "two", 0);
    old.close();

    const store = new MemoryStore({ dbPath: file });
    expect(store.getById("one")?.state).toBe("live");
    expect(store.getById("two")?.state).toBe(withLifecycle ? "live" : "deleted");
    store.create({
      workspaceHash: "ws",
      sessionId: "s",
      category: "preference",
      topic: "t",
      content: "now accepted"
    });
    store.close();

    expect(names(dir)).toContain("memories.db.pre-migration");
    const copy = new DatabaseSync(path.join(dir, "memories.db.pre-migration"));
    expect(copy.prepare("SELECT count(*) AS n FROM memories").get()).toEqual({ n: 2 });
    copy.close();
    const raw = new DatabaseSync(file);
    expect(raw.prepare("PRAGMA user_version").get()).toEqual({ user_version: 1 });
    raw.close();
    expect(drainStorageEvents()).toEqual([]);
  });

  it("keeps the old table, the copy and the unstamped version when the rebuild fails, and says so", () => {
    const file = path.join(dir, "memories.db");
    const old = new DatabaseSync(file);
    old.exec(`CREATE TABLE memories ${LEGACY_UNCHECKED_BODY};`);
    insertMemory(old, "fine");
    insertMemory(old, "out-of-range", 5);
    old.close();

    const store = new MemoryStore({ dbPath: file });
    expect(store.getById("out-of-range")).toBeDefined();
    expect(() =>
      store.create({
        workspaceHash: "ws",
        sessionId: "s",
        category: "preference",
        topic: "t",
        content: "rejected by the old constraint"
      })
    ).toThrow();
    store.close();

    const raw = new DatabaseSync(file);
    expect(raw.prepare("PRAGMA user_version").get()).toEqual({ user_version: 0 });
    raw.close();
    const [event] = drainStorageEvents();
    expect(event).toMatchObject({
      kind: "database_migration_failed",
      database: "memories.db",
      backup: expect.stringMatching(/memories\.db\.pre-migration$/)
    });
    const copy = new DatabaseSync(path.join(dir, "memories.db.pre-migration"));
    expect(copy.prepare("SELECT count(*) AS n FROM memories").get()).toEqual({ n: 2 });
    copy.close();
  });

  it("rolls back a rebuild that dies between drop and rename, then finishes on the next open", () => {
    const file = path.join(dir, "memories.db");
    const old = new DatabaseSync(file);
    old.exec(`CREATE TABLE memories ${LEGACY_BODY};`);
    insertMemory(old, "survivor");
    const dying = {
      exec: (sql: string) => {
        if (sql.startsWith("ALTER TABLE memories_migration RENAME")) throw new Error("power cut");
        old.exec(sql);
      },
      prepare: (sql: string) => old.prepare(sql)
    } as unknown as DatabaseSync;

    const failure = migrateCategoryConstraint(dying);
    expect(failure?.message).toBe("power cut");
    expect(old.prepare("SELECT id FROM memories").all()).toEqual([{ id: "survivor" }]);
    expect(
      old.prepare("SELECT name FROM sqlite_master WHERE name = 'memories_migration'").all()
    ).toEqual([]);
    old.close();

    const store = new MemoryStore({ dbPath: file });
    expect(store.getById("survivor")?.state).toBe("live");
    store.close();
  });

  it("finds the rows by text after a crash between the rebuild and the index rebuild", () => {
    const file = path.join(dir, "memories.db");
    const old = new DatabaseSync(file);
    old.exec(`CREATE TABLE memories ${LEGACY_BODY};`);
    migrateLifecycleState(old);
    initializeFts(old, { ftsAvailable: false });
    insertMemory(old, "gone");
    insertMemory(old, "kept");
    old.prepare("DELETE FROM memories WHERE id = 'gone'").run();
    // The rebuild renumbers rowids; the process dies before anything reindexes.
    expect(migrateCategoryConstraint(old)).toBeUndefined();
    old.close();

    const store = new MemoryStore({ dbPath: file });
    expect(
      store.search({ workspaceHash: "ws", searchTerm: "topic-kept" }).map((m) => m.id)
    ).toEqual(["kept"]);
    store.close();
  });

  it("does not migrate when the copy cannot be made, and reports it", () => {
    const file = path.join(dir, "memories.db");
    const old = new DatabaseSync(file);
    old.exec(`CREATE TABLE memories ${LEGACY_BODY};`);
    insertMemory(old, "kept");
    old.close();
    // The copy's place is taken by a non-empty directory: the swap-in fails like a full disk would.
    const blocker = path.join(dir, "memories.db.pre-migration");
    mkdirSync(blocker);
    writeFileSync(path.join(blocker, "x"), "x");

    const store = new MemoryStore({ dbPath: file });
    store.close();

    const raw = new DatabaseSync(file);
    expect(raw.prepare("PRAGMA user_version").get()).toEqual({ user_version: 0 });
    expect(
      raw.prepare("SELECT sql FROM sqlite_master WHERE name = 'memories'").get()
    ).toMatchObject({
      sql: expect.not.stringContaining("'preference'")
    });
    raw.close();
    expect(names(dir).filter((n) => n.endsWith(".tmp"))).toEqual([]);
    expect(drainStorageEvents()).toMatchObject([{ kind: "database_migration_failed" }]);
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
