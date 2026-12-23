/**
 * SQLite files shared between processes (code + chat runtimes, the CLI): the
 * busy budget, and the two ways a backup moves a live database — a
 * consistent single-file snapshot out, and a restore through SQLite's own
 * locking in. Copying `db`/`-wal`/`-shm` as files tears, and a file dropped
 * over a database a peer has open corrupts it.
 */
import { randomUUID } from "node:crypto";
import {
  chmodSync,
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readSync,
  renameSync,
  rmSync,
  statSync
} from "node:fs";
import path from "node:path";
import { DatabaseSync, backup, type SQLInputValue, type StatementSync } from "node:sqlite";
import { fsyncDirSync } from "./atomic-write.js";
import { instrumentSqliteDatabase } from "./sqlite-op-timing.js";
import { noteSuppressedError, unknownErrorMessage } from "./unknown-error.js";

/**
 * Pause between retries of a backup that found the destination locked by a peer; the retry loop
 * is bounded by SQLITE_BUSY_TIMEOUT_MS.
 * @provenance design
 */
const BACKUP_BUSY_RETRY_MS = 20;

/** The rows of `statement` typed as the row its SELECT lists; the one place the driver's untyped rows are cast. */
export function rowsOf<Row>(statement: StatementSync, ...params: SQLInputValue[]): Row[] {
  return statement.all(...params) as Row[];
}

/** How long a SQLite writer waits for another connection's transaction. */
export const SQLITE_BUSY_TIMEOUT_MS = 5000;

/** The first bytes of every SQLite 3 database. @provenance external */
const SQLITE_HEADER = Buffer.from("SQLite format 3\u0000", "latin1");

/** Whether the file at `file` is a SQLite database, by its header; false when it cannot be read. */
export function isSqliteFile(file: string): boolean {
  let fd: number | undefined;
  try {
    if (!statSync(file).isFile()) return false;
    fd = openSync(file, "r");
    const header = Buffer.alloc(SQLITE_HEADER.length);
    return (
      readSync(fd, header, 0, header.length, 0) === header.length && header.equals(SQLITE_HEADER)
    );
  } catch (error) {
    noteSuppressedError("sqlite-file.isSqliteFile", error, "probe");
    return false;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** A consistent single-file snapshot of the open database `db` (`VACUUM INTO`). */
export function snapshotInto(db: DatabaseSync, destFile: string): void {
  mkdirSync(path.dirname(destFile), { recursive: true });
  db.prepare("VACUUM INTO ?").run(destFile);
}

/** Snapshot the database at `sourceFile` without touching its schema; false when there is none. */
export function snapshotSqliteFile(sourceFile: string, destFile: string): boolean {
  if (!existsSync(sourceFile)) return false;
  const db = new DatabaseSync(sourceFile);
  try {
    db.exec(`PRAGMA busy_timeout = ${SQLITE_BUSY_TIMEOUT_MS};`);
    snapshotInto(db, destFile);
  } finally {
    db.close();
  }
  return true;
}

/**
 * `backup()` opens its destination itself and reports a lock held by a peer as
 * an error with code 0 ("not an error") instead of waiting, so the wait is
 * ours.
 */
function isBackupBusy(error: unknown): boolean {
  const code = (error as { errcode?: unknown }).errcode;
  return typeof code === "number" && (code === 0 || code === 5 || code === 6);
}

/**
 * Make the database at `destFile` hold the contents of the one at
 * `sourceFile` through SQLite's backup API, which takes the destination's
 * write lock — so peers with the file open see the change as an ordinary
 * commit. The destination keeps its journal mode; a missing one is created.
 */
export async function replaceSqliteContents(sourceFile: string, destFile: string): Promise<void> {
  mkdirSync(path.dirname(destFile), { recursive: true });
  const source = new DatabaseSync(sourceFile);
  try {
    const deadline = Date.now() + SQLITE_BUSY_TIMEOUT_MS;
    for (;;) {
      try {
        await backup(source, destFile);
        break;
      } catch (error) {
        if (!isBackupBusy(error) || Date.now() >= deadline) throw error;
        await new Promise((resolve) => setTimeout(resolve, BACKUP_BUSY_RETRY_MS));
      }
    }
  } finally {
    source.close();
  }
  chmodSync(destFile, 0o600); // owner-only, like the stores that create these files
}

/** What happened to a database at open that the user must hear about (`surfaceStorageEvents`). */
export type StorageEvent =
  | { kind: "database_set_aside"; database: string; movedTo: string; recovered: boolean }
  | { kind: "database_newer"; database: string; found: number; supported: number }
  | { kind: "database_migration_failed"; database: string; error: string; backup?: string };

/** Events kept until a chat drains them; a database that fails every open must not grow this. @provenance cap */
const MAX_PENDING_EVENTS = 20;
const pendingEvents: StorageEvent[] = [];
const announced = new Set<string>();

/** Queue `event` once per kind and file; transient handles reopen the same file many times. */
export function recordStorageEvent(event: StorageEvent, file: string): void {
  const key = `${event.kind}:${file}`;
  if (announced.has(key) || pendingEvents.length >= MAX_PENDING_EVENTS) return;
  announced.add(key);
  pendingEvents.push(event);
}

/** Hand the queued events to the chat that tells the user; each is returned once. */
export function drainStorageEvents(): StorageEvent[] {
  return pendingEvents.splice(0);
}

/** SQLite result codes SQLITE_CORRUPT and SQLITE_NOTADB. @provenance external */
const SQLITE_CORRUPT = 11;
/** @provenance external */
const SQLITE_NOTADB = 26;

class DamagedDatabaseError extends Error {
  constructor(detail: string) {
    super(`database failed its integrity check: ${detail}`);
    this.name = "DamagedDatabaseError";
  }
}

/** The file is damaged (bad header, torn pages) — the only failures that justify setting it aside. */
export function isCorruptDatabaseError(error: unknown): boolean {
  if (error instanceof DamagedDatabaseError) return true;
  const code = (error as { errcode?: unknown }).errcode;
  return typeof code === "number" && ((code & 0xff) === SQLITE_CORRUPT || code === SQLITE_NOTADB);
}

export interface GuardedSqliteSpec {
  /** Names the handle in the timing log. */
  label: string;
  /** Highest `user_version` this build understands; a higher file opens read-only. */
  schemaVersion: number;
  /** On a writable handle: pragmas and migration. A corrupt-file failure here sets the file aside too. */
  setup: (db: DatabaseSync) => void;
  /** False for a rebuildable cache: its rows are not copied back, the next fill starts clean. Default true. */
  salvage?: boolean;
}

/** Files whose integrity was checked this process: the page scan costs ~0.2 s per 0.5 GB (warm). */
const verified = new Set<string>();

const readOnlyHandles = new WeakSet<DatabaseSync>();

/** True for a handle opened read-only because its file is from a newer Mokun. */
export function isReadOnlyHandle(db: DatabaseSync): boolean {
  return readOnlyHandles.has(db);
}

function userVersion(db: DatabaseSync): number {
  return (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
}

function assertIntact(db: DatabaseSync): void {
  const rows = db.prepare("PRAGMA quick_check(1)").all() as Array<{ quick_check: string }>;
  const verdict = rows[0]?.quick_check;
  if (verdict !== "ok") throw new DamagedDatabaseError(verdict ?? "no result");
}

/**
 * Integrity check through a read-only connection, which never checkpoints or
 * removes the `-wal` on close, so a damaged file reaches `setAside` exactly as
 * it was. A file the probe cannot judge (a crashed peer's WAL needs recovery,
 * which a read-only connection cannot run) is checked on the writable handle.
 */
function probeIntact(dbPath: string): void {
  if (verified.has(dbPath) || !existsSync(dbPath)) return;
  let probe: DatabaseSync | undefined;
  try {
    probe = new DatabaseSync(dbPath, { readOnly: true });
    assertIntact(probe);
    verified.add(dbPath);
  } catch (error) {
    if (isCorruptDatabaseError(error)) throw error;
    noteSuppressedError("sqlite-file.probeIntact", error, "probe");
  } finally {
    probe?.close();
  }
}

function openOnce(dbPath: string, spec: GuardedSqliteSpec): DatabaseSync {
  probeIntact(dbPath);
  const db = instrumentSqliteDatabase(new DatabaseSync(dbPath), spec.label);
  try {
    db.exec(`PRAGMA busy_timeout = ${SQLITE_BUSY_TIMEOUT_MS};`);
    const found = userVersion(db);
    if (found > spec.schemaVersion) {
      db.close();
      recordStorageEvent(
        {
          kind: "database_newer",
          database: path.basename(dbPath),
          found,
          supported: spec.schemaVersion
        },
        dbPath
      );
      const readOnly = instrumentSqliteDatabase(
        new DatabaseSync(dbPath, { readOnly: true }),
        spec.label
      );
      readOnlyHandles.add(readOnly);
      return readOnly;
    }
    if (!verified.has(dbPath)) {
      assertIntact(db);
      verified.add(dbPath);
    }
    try {
      chmodSync(dbPath, 0o600);
    } catch (error) {
      noteSuppressedError("sqlite-file.openOnce.chmod", error, "probe");
    }
    spec.setup(db);
    return db;
  } catch (error) {
    try {
      db.close();
    } catch (closeError) {
      noteSuppressedError("sqlite-file.openOnce.close", closeError, "probe");
    }
    throw error;
  }
}

/** `"name"` as an SQL identifier. */
const quoted = (name: string): string => `"${name.replaceAll('"', '""')}"`;

function columnsOf(db: DatabaseSync, schema: string, table: string): string[] {
  return (
    db.prepare(`PRAGMA ${schema}.table_info(${quoted(table)})`).all() as Array<{ name: string }>
  ).map((column) => column.name);
}

/** Tables of the damaged file that hold rows (not virtual tables or their shadow tables). */
function plainTables(db: DatabaseSync): string[] {
  const rows = db
    .prepare("SELECT name, sql FROM damaged.sqlite_master WHERE type = 'table'")
    .all() as Array<{ name: string; sql: string | null }>;
  const virtual = rows.filter((r) => /^\s*CREATE VIRTUAL/i.test(r.sql ?? "")).map((r) => r.name);
  return rows
    .map((row) => row.name)
    .filter((name) => !name.startsWith("sqlite_") && !virtual.some((v) => name.startsWith(`${v}_`)))
    .filter((name) => !virtual.includes(name));
}

/**
 * Row copy of what SQLite can still read — `node:sqlite` has no `.recover`,
 * and `VACUUM INTO` fails on any damaged page. The set-aside files are copied
 * (the originals stay unopened), attached, and each table that also exists in
 * the fresh schema is copied in its own transaction with foreign keys checked
 * at commit: a table whose scan hits a damaged page, or whose rows lost their
 * parents, is skipped whole. Returns the number of rows copied.
 */
function salvageRows(db: DatabaseSync, movedTo: string): number {
  const scratch = `${movedTo}.salvage-${randomUUID()}`;
  mkdirSync(scratch);
  const copy = path.join(scratch, "damaged.db");
  let copied = 0;
  try {
    for (const suffix of ["", "-wal", "-shm"]) {
      if (existsSync(movedTo + suffix)) copyFileSync(movedTo + suffix, copy + suffix);
    }
    db.prepare("ATTACH DATABASE ? AS damaged").run(copy);
    for (const table of plainTables(db)) {
      try {
        const fresh = columnsOf(db, "main", table);
        const old = new Set(columnsOf(db, "damaged", table));
        const shared = fresh.filter((column) => old.has(column)).map(quoted);
        if (shared.length === 0) continue;
        const list = shared.join(", ");
        db.exec("BEGIN IMMEDIATE; PRAGMA defer_foreign_keys = ON;");
        try {
          const result = db
            .prepare(
              `INSERT OR IGNORE INTO main.${quoted(table)} (${list}) SELECT ${list} FROM damaged.${quoted(table)}`
            )
            .run();
          db.exec("COMMIT");
          copied += Number(result.changes);
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
      } catch (error) {
        noteSuppressedError("sqlite-file.salvageRows", error, "best-effort");
      }
    }
  } catch (error) {
    noteSuppressedError("sqlite-file.salvageRows.attach", error, "best-effort");
  } finally {
    try {
      db.exec("DETACH DATABASE damaged");
    } catch (error) {
      noteSuppressedError("sqlite-file.salvageRows.detach", error, "probe");
    }
    rmSync(scratch, { recursive: true, force: true });
  }
  return copied;
}

/** Move the database and its `-wal`/`-shm` aside as `.corrupt-<id>`; they are never deleted. */
function setAside(dbPath: string): string {
  const movedTo = `${dbPath}.corrupt-${randomUUID()}`;
  for (const suffix of ["", "-wal", "-shm"]) {
    if (existsSync(dbPath + suffix)) renameSync(dbPath + suffix, movedTo + suffix);
  }
  fsyncDirSync(path.dirname(dbPath));
  verified.delete(dbPath);
  return movedTo;
}

/**
 * Open a user-data SQLite file the way the JSON stores open theirs
 * (`storage-kit.ts`): a damaged file is set aside and replaced by a fresh one that gets
 * back the rows still readable, a file written by a newer Mokun opens read-only and is never
 * migrated or modified. Only corruption sets a file aside — a busy or
 * unreadable one propagates, so a permissions slip never costs the history.
 */
export function openGuardedSqlite(dbPath: string, spec: GuardedSqliteSpec): DatabaseSync {
  mkdirSync(path.dirname(dbPath), { recursive: true });
  try {
    return openOnce(dbPath, spec);
  } catch (error) {
    if (!isCorruptDatabaseError(error)) throw error;
    const movedTo = setAside(dbPath);
    const db = openOnce(dbPath, spec);
    const recovered = spec.salvage !== false && salvageRows(db, movedTo) > 0;
    recordStorageEvent(
      { kind: "database_set_aside", database: path.basename(dbPath), movedTo, recovered },
      movedTo
    );
    return db;
  }
}

/** The main file behind an open handle. */
function databaseFile(db: DatabaseSync): string {
  const rows = db.prepare("PRAGMA database_list").all() as Array<{ name: string; file: string }>;
  return rows.find((row) => row.name === "main")?.file ?? "";
}

/**
 * Before a migration that rewrites tables: a `VACUUM INTO` copy beside the
 * database (`<file>.pre-migration`), replacing the previous one, so the last
 * state before an upgrade survives a migration bug. Throws when the copy
 * cannot be made — the caller must then not migrate. Call outside a transaction.
 */
export function backupBeforeMigration(db: DatabaseSync): string {
  const file = databaseFile(db);
  if (!file) throw new Error("in-memory database has no file to copy");
  const destination = `${file}.pre-migration`;
  const staging = `${destination}.${randomUUID()}.tmp`;
  try {
    db.prepare("VACUUM INTO ?").run(staging);
    chmodSync(staging, 0o600);
    renameSync(staging, destination);
  } catch (error) {
    rmSync(staging, { force: true });
    throw error;
  }
  fsyncDirSync(path.dirname(destination));
  return destination;
}

/** Queue the user notice for a migration that did not complete. */
export function reportMigrationFailure(db: DatabaseSync, error: unknown, backup?: string): void {
  const file = databaseFile(db);
  recordStorageEvent(
    {
      kind: "database_migration_failed",
      database: path.basename(file),
      error: unknownErrorMessage(error),
      ...(backup ? { backup } : {})
    },
    file
  );
}
