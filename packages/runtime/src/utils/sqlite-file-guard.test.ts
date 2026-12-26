import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  readdirSync,
  readFileSync,
  statSync,
  truncateSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { openSessionDbFile } from "../sessions/session-db.js";
import { backupBeforeMigration, openGuardedSqlite, rowsOf } from "./sqlite-file.js";
import { drainStorageEvents } from "./sqlite-storage-events.js";

const sha = (file: string): string => createHash("sha256").update(readFileSync(file)).digest("hex");
const names = (dir: string): string[] => readdirSync(dir).sort();

function insertSession(db: DatabaseSync, id: string): void {
  db.prepare(
    `INSERT INTO sessions (id, title, created_at, updated_at, message_count, byte_size, rev,
       activity_hashes, record_json) VALUES (?, 'Invented chat', 1, 2, 0, 0, 1, '[]', '{}')`
  ).run(id);
}

function sessionIds(db: DatabaseSync): string[] {
  return (db.prepare("SELECT id FROM sessions ORDER BY id").all() as Array<{ id: string }>).map(
    (row) => row.id
  );
}

/** A populated sessions file at `file`, copied from a seed so this process has not verified it. */
function populatedSessionsFile(file: string, count: number): void {
  const seed = openSessionDbFile(path.join(dir, "seed.db"));
  for (let i = 0; i < count; i++) insertSession(seed, `chat-${String(i).padStart(3, "0")}`);
  seed.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  seed.close();
  copyFileSync(path.join(dir, "seed.db"), file);
}

let dir: string;
beforeEach(() => {
  dir = makeTempDirSync("mokun-sqlite-guard-");
  drainStorageEvents();
});
afterEach(() => {
  drainStorageEvents();
});

describe("a damaged sessions database", () => {
  it("is set aside byte for byte when the file is garbage, and a fresh one opens", () => {
    const file = path.join(dir, "sessions.db");
    const garbage = Buffer.from("this is not a database ".repeat(400));
    writeFileSync(file, garbage);

    const db = openSessionDbFile(file);
    expect(sessionIds(db)).toEqual([]);
    insertSession(db, "after");
    db.close();

    const aside = names(dir).filter((name) => name.startsWith("sessions.db.corrupt-"));
    expect(aside).toHaveLength(1);
    expect(readFileSync(path.join(dir, aside[0]!)).equals(garbage)).toBe(true);
    const events = drainStorageEvents();
    expect(events).toEqual([
      {
        kind: "database_set_aside",
        database: "sessions.db",
        movedTo: path.join(dir, aside[0]!),
        recovered: false
      }
    ]);
  });

  it("is set aside when the file is truncated mid-page, untouched", () => {
    const file = path.join(dir, "sessions.db");
    populatedSessionsFile(file, 400);
    truncateSync(file, Math.floor(statSync(file).size * 0.6) + 17);
    writeFileSync(`${file}-wal`, Buffer.alloc(0));
    const damagedBytes = sha(file);

    const db = openSessionDbFile(file);
    db.close();

    const aside = names(dir).filter((name) => /^sessions\.db\.corrupt-[0-9a-f-]+$/.test(name));
    expect(aside).toHaveLength(1);
    expect(sha(path.join(dir, aside[0]!))).toBe(damagedBytes);
    const check = new DatabaseSync(file);
    expect(check.prepare("PRAGMA quick_check(1)").get()).toEqual({ quick_check: "ok" });
    check.close();
    expect(drainStorageEvents()).toHaveLength(1);
  });

  it("salvages the rows into a fresh file when only an index page is damaged", () => {
    const file = path.join(dir, "sessions.db");
    populatedSessionsFile(file, 40);
    // Page 4 is the sessions_updated index; the table pages stay readable and are row-copied.
    const bytes = readFileSync(file);
    bytes.fill(0xff, 4096 * 3, 4096 * 4);
    writeFileSync(file, bytes);

    const db = openSessionDbFile(file);
    const kept = sessionIds(db);
    db.close();

    const [event] = drainStorageEvents();
    expect(event).toMatchObject({ kind: "database_set_aside", recovered: true });
    expect(kept).toHaveLength(40);
    expect(sha((event as { movedTo: string }).movedTo)).toBe(
      createHash("sha256").update(bytes).digest("hex")
    );
    expect(names(dir).filter((n) => n.includes("salvage"))).toEqual([]);
  });

  it("starts empty when the table pages are unreadable and nothing can be salvaged", () => {
    const file = path.join(dir, "sessions.db");
    populatedSessionsFile(file, 40);
    const bytes = readFileSync(file);
    bytes.fill(0xff, 4096, 4096 * 2); // page 2: the sessions table itself
    writeFileSync(file, bytes);

    const db = openSessionDbFile(file);
    expect(sessionIds(db)).toEqual([]);
    db.close();
    expect(drainStorageEvents()).toMatchObject([{ kind: "database_set_aside", recovered: false }]);
  });

  it("does not move a file it merely cannot read", () => {
    const file = path.join(dir, "sessions.db");
    openSessionDbFile(file).close();
    chmodSync(file, 0o000);
    try {
      expect(() => openSessionDbFile(file)).toThrow();
    } finally {
      chmodSync(file, 0o600);
    }
    expect(names(dir).filter((name) => name.includes("corrupt"))).toEqual([]);
    expect(drainStorageEvents()).toEqual([]);
  });
});

describe("a sessions database from a newer Mokun", () => {
  it("opens read-only, is left byte for byte as it was, and is announced once", () => {
    const file = path.join(dir, "sessions.db");
    const seed = openSessionDbFile(file);
    insertSession(seed, "kept");
    seed.exec("PRAGMA wal_checkpoint(TRUNCATE); PRAGMA user_version = 99;");
    seed.close();
    const before = sha(file);

    const db = openSessionDbFile(file);
    expect(sessionIds(db)).toEqual(["kept"]);
    expect(() => insertSession(db, "blocked")).toThrow(/readonly/i);
    db.close();
    openSessionDbFile(file).close();

    expect(sha(file)).toBe(before);
    expect(drainStorageEvents()).toEqual([
      { kind: "database_newer", database: "sessions.db", found: 99, supported: 5 }
    ]);
  });
});

describe("migration copy", () => {
  it("keeps only the last copy", () => {
    const file = path.join(dir, "x.db");
    const db = openGuardedSqlite(file, { label: "x", schemaVersion: 1, setup: () => undefined });
    db.exec("CREATE TABLE t (v TEXT); INSERT INTO t VALUES ('first');");
    const copy = backupBeforeMigration(db);
    db.exec("INSERT INTO t VALUES ('second');");
    expect(backupBeforeMigration(db)).toBe(copy);
    db.close();

    expect(names(dir)).toEqual(["x.db", "x.db.pre-migration"].sort());
    const check = new DatabaseSync(copy);
    expect(check.prepare("SELECT count(*) AS n FROM t").get()).toEqual({ n: 2 });
    check.close();
  });
});

describe("rowsOf", () => {
  it("returns the rows of a statement with its parameters bound", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("CREATE TABLE t (id INTEGER, name TEXT); INSERT INTO t VALUES (1, 'a'), (2, 'b');");
    const rows = rowsOf<{ id: number; name: string }>(
      db.prepare("SELECT id, name FROM t WHERE id > ? ORDER BY id"),
      0
    );
    expect(rows.map((row) => row.name)).toEqual(["a", "b"]);
    db.close();
  });
});
