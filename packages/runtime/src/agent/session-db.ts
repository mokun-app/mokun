/**
 * Session store database — the authoritative persistence for chat sessions
 * (`sessions.db` beside the JSON archive in the sessions directory).
 *
 * Why a database and not the per-session JSON files: listing walked every
 * byte of every transcript on every sidebar refresh, saves rewrote whole
 * multi-megabyte files, and the chat-mode dir watcher turned both into a
 * self-sustaining save/refresh loop. Rows make list a query, saves
 * append-only diffs, and multi-process access (code + chat runtime) WAL-safe.
 *
 * The JSON files stay as the import source (a new/changed file is imported
 * once, tracked in `session_imports`) and as the export format — never as a
 * second live copy: only this database is written.
 *
 * The import feed skips a directory whose mtime is unchanged since its last
 * scan (and old enough to trust, see `session-db-import.ts`). WAL writes touch
 * existing files in place, so a directory mtime only moves when an entry is
 * added/renamed/removed — exactly when a new session file could appear; a
 * re-saved file keeps its id and the database wins.
 */
import path from "node:path";
import { mkdirSync, existsSync, openSync, closeSync, chmodSync } from "node:fs";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import { getSessionsDir, sessionTranscriptCache } from "./session-file-io.js";
import { upgradeLegacyColumns } from "./session-db-columns.js";
import { ensurePreviewColumn } from "./session-db-preview.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import {
  SQLITE_BUSY_TIMEOUT_MS,
  backupBeforeMigration,
  openGuardedSqlite,
  reportMigrationFailure
} from "../utils/sqlite-file.js";
const SESSION_DB_SCHEMA_VERSION = 5; // @provenance contract

export interface SessionRow {
  id: string;
  title: string | null;
  workspaceRoot: string | null;
  projectName: string | null;
  repoRoot: string | null;
  worktreePath: string | null;
  gitBranch: string | null;
  createdAt: number;
  updatedAt: number;
  archivedAt: number | null;
  pinnedAt: number | null;
  /** Run origin (`session-run-origin.ts`), JSON; null for a chat the user started. */
  originJson: string | null;
  /** ISO time the user first opened a run chat; null = never. */
  openedAt: string | null;
  /** Where an imported chat came from (`session-run-origin.ts`), JSON; null for a native chat. */
  importedFromJson: string | null;
  messageCount: number;
  byteSize: number;
  rev: number;
  /** Sorted per-message activity keys (`activityKeys`), JSON array. */
  activityHashes: string;
  /** `SessionData` minus the list columns and messages, JSON object. */
  recordJson: string;
}

export interface SessionMessageRow {
  seq: number;
  restoreIndex: number | null;
  orderValue: number;
  role: string;
  createdAt: number;
  json: string;
}

export interface ImportedFileState {
  mtimeMs: number;
  size: number;
  needsSanitize: boolean;
}

export function sessionDbPathFor(sessionsDir: string): string {
  return path.join(sessionsDir, "sessions.db");
}

/**
 * Drop the row (and its messages) of `id` from the database in `sessionsDir`,
 * if one exists — for a caller that purges a chat by directory (incognito).
 */
export function deleteSessionRowIn(sessionsDir: string, id: string): void {
  const file = sessionDbPathFor(sessionsDir);
  if (!existsSync(file)) return;
  const db = openSessionDbFile(file);
  try {
    withSessionTx(db, () => db.prepare("DELETE FROM sessions WHERE id = ?").run(id));
  } finally {
    db.close();
  }
  sessionTranscriptCache.invalidate(id);
}

let openDb: DatabaseSync | null = null;
let openDbPath: string | null = null;
const statementsByHandle = new WeakMap<DatabaseSync, Map<string, StatementSync>>();

/**
 * A cached prepared statement for `db`. Statements bind to one database
 * handle, so each handle (the shared one and the transient ones backup opens)
 * keeps its own cache, which dies with it.
 */
export function prepared(db: DatabaseSync, sql: string): StatementSync {
  let cache = statementsByHandle.get(db);
  if (!cache) {
    cache = new Map();
    statementsByHandle.set(db, cache);
  }
  let statement = cache.get(sql);
  if (!statement) {
    statement = db.prepare(sql);
    cache.set(sql, statement);
  }
  return statement;
}

/** Create the file owner-only; losing the creation race to a peer process is fine. */
function createSessionDbFile(dbPath: string): void {
  try {
    // Match the JSON envelope files: owner-only, never world-readable.
    closeSync(openSync(dbPath, "wx", 0o600));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return;
    throw error;
  }
  chmodSync(dbPath, 0o600);
}

/**
 * Open (creating if missing) and migrate the session database at `dbPath`.
 * The shared handle of this process comes from `ensureSessionDb`; backup and
 * restore open transient handles on other directories.
 */
export function openSessionDbFile(dbPath: string): DatabaseSync {
  mkdirSync(path.dirname(dbPath), { recursive: true });
  createSessionDbFile(dbPath);
  return openGuardedSqlite(dbPath, {
    label: "sessions",
    schemaVersion: SESSION_DB_SCHEMA_VERSION,
    setup: (db) => {
      // First: the journal-mode switch and the migration already contend with
      // the peer runtime (code + chat) that keeps this file open.
      db.exec(`PRAGMA busy_timeout = ${SQLITE_BUSY_TIMEOUT_MS};`);
      enableWal(db);
      db.exec("PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;");
      migrateSessionDb(db);
      ensurePreviewColumn(db);
    }
  });
}

export function ensureSessionDb(): DatabaseSync {
  const dbPath = sessionDbPathFor(getSessionsDir());
  // Tests redirect HOME between cases: a stale handle must not serve the
  // previous directory's database.
  if (openDb && openDbPath !== dbPath) {
    openDb.close();
    openDb = null;
    openDbPath = null;
  }
  if (openDb) return openDb;
  openDb = openSessionDbFile(dbPath);
  openDbPath = dbPath;
  return openDb;
}

/** SQLITE_BUSY after the busy budget — the one error a caller should retry later. */
export function isBusyError(error: unknown): boolean {
  const code = (error as { errcode?: unknown }).errcode;
  return typeof code === "number" && (code & 0xff) === 5; // SQLITE_BUSY
}

/**
 * Switch a fresh file to WAL. SQLite answers BUSY to a journal-mode switch
 * that collides with a peer's first open without consulting the busy handler,
 * so the wait is ours. The mode persists in the file: later opens skip it.
 */
function enableWal(db: DatabaseSync): void {
  const mode = (db.prepare("PRAGMA journal_mode").get() as { journal_mode: string }).journal_mode;
  if (mode === "wal") return;
  const deadline = Date.now() + SQLITE_BUSY_TIMEOUT_MS;
  for (;;) {
    try {
      db.exec("PRAGMA journal_mode = WAL;");
      return;
    } catch (error) {
      if (!isBusyError(error) || Date.now() >= deadline) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5 + Math.random() * 15);
    }
  }
}

function userVersionOf(db: DatabaseSync): number {
  return (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
}

/**
 * Copy an existing database before it is rewritten (the column rename of an
 * older shape); a failed copy stops the migration — the failure is reported.
 */
function backupLegacyShape(db: DatabaseSync): string | undefined {
  const version = userVersionOf(db);
  if (version === 0 || version >= SESSION_DB_SCHEMA_VERSION) return undefined;
  try {
    return backupBeforeMigration(db);
  } catch (error) {
    reportMigrationFailure(db, error);
    throw error;
  }
}

function migrateSessionDb(db: DatabaseSync): void {
  if (userVersionOf(db) >= SESSION_DB_SCHEMA_VERSION) return;
  const backup = backupLegacyShape(db);
  try {
    migrateUnderLock(db);
  } catch (error) {
    reportMigrationFailure(db, error, backup);
    throw error;
  }
}

function migrateUnderLock(db: DatabaseSync): void {
  // One writer migrates; a peer that waited re-reads the version under the lock.
  withSessionTx(db, () => {
    if (userVersionOf(db) >= SESSION_DB_SCHEMA_VERSION) return;
    db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      title TEXT,
      workspace_root TEXT,
      project_name TEXT,
      repo_root TEXT,
      worktree_path TEXT,
      branch_name TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      archived_at INTEGER,
      pinned_at INTEGER,
      origin_json TEXT,
      opened_at TEXT,
      imported_from_json TEXT,
      message_count INTEGER NOT NULL,
      byte_size INTEGER NOT NULL,
      rev INTEGER NOT NULL,
      activity_hashes TEXT NOT NULL,
      record_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_updated ON sessions(updated_at DESC, id ASC);
    CREATE TABLE IF NOT EXISTS messages (
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      seq INTEGER NOT NULL,
      restore_index INTEGER,
      order_value REAL NOT NULL,
      role TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      message_json TEXT NOT NULL,
      PRIMARY KEY (session_id, seq)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS messages_paging ON messages(session_id, restore_index);
    CREATE TABLE IF NOT EXISTS session_imports (
      path TEXT PRIMARY KEY,
      mtime_ms REAL NOT NULL,
      size INTEGER NOT NULL,
      needs_sanitize INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS session_import_dirs (
      path TEXT PRIMARY KEY,
      mtime_ms REAL NOT NULL
    );
  `);
    upgradeLegacyColumns(db);
    db.exec(`PRAGMA user_version = ${SESSION_DB_SCHEMA_VERSION};`);
  });
}

/** `fn` between `begin` and COMMIT; any throw rolls back. */
function inTransaction<T>(db: DatabaseSync, begin: string, fn: () => T): T {
  db.exec(begin);
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch (rollbackError) {
      noteSuppressedError("session-db.inTransaction.rollback", rollbackError, "probe");
    }
    throw error;
  }
}

/** A write transaction: takes the database's one write lock up front. */
export function withSessionTx<T>(db: DatabaseSync, fn: () => T): T {
  return inTransaction(db, "BEGIN IMMEDIATE", fn);
}

/** One consistent read snapshot; takes no write lock, so a peer's writer is never held up. */
export function withReadTx<T>(db: DatabaseSync, fn: () => T): T {
  return inTransaction(db, "BEGIN", fn);
}

function toSessionRow(record: Record<string, unknown>): SessionRow {
  return {
    id: record.id as string,
    title: (record.title as string | null) ?? null,
    workspaceRoot: (record.workspace_root as string | null) ?? null,
    projectName: (record.project_name as string | null) ?? null,
    repoRoot: (record.repo_root as string | null) ?? null,
    worktreePath: (record.worktree_path as string | null) ?? null,
    gitBranch: (record.branch_name as string | null) ?? null,
    createdAt: record.created_at as number,
    updatedAt: record.updated_at as number,
    archivedAt: (record.archived_at as number | null) ?? null,
    pinnedAt: (record.pinned_at as number | null) ?? null,
    originJson: (record.origin_json as string | null) ?? null,
    openedAt: (record.opened_at as string | null) ?? null,
    importedFromJson: (record.imported_from_json as string | null) ?? null,
    messageCount: record.message_count as number,
    byteSize: record.byte_size as number,
    rev: record.rev as number,
    activityHashes: record.activity_hashes as string,
    recordJson: record.record_json as string
  };
}

export const SESSION_COLUMNS = `id, title, workspace_root, project_name, repo_root, worktree_path,
  branch_name, created_at, updated_at, archived_at, pinned_at, origin_json, opened_at, imported_from_json, message_count, byte_size, rev,
  activity_hashes, record_json`;

export function getSessionRow(db: DatabaseSync, id: string): SessionRow | undefined {
  const record = prepared(db, `SELECT ${SESSION_COLUMNS} FROM sessions WHERE id = ?`).get(id) as
    | Record<string, unknown>
    | undefined;
  return record ? toSessionRow(record) : undefined;
}

export function sessionRowExists(db: DatabaseSync, id: string): boolean {
  return prepared(db, "SELECT 1 AS present FROM sessions WHERE id = ?").get(id) !== undefined;
}

export function listSessionRows(db: DatabaseSync): SessionRow[] {
  const records = prepared(
    db,
    `SELECT ${SESSION_COLUMNS} FROM sessions ORDER BY updated_at DESC, id ASC`
  ).all() as Array<Record<string, unknown>>;
  return records.map(toSessionRow);
}

/**
 * Insert a row, or overwrite an existing one and bump its `rev` in SQL (the
 * `rev` of `row` only seeds a new row). Call inside `withSessionTx`.
 */
export function upsertSessionRow(db: DatabaseSync, row: SessionRow): void {
  prepared(
    db,
    `INSERT INTO sessions (${SESSION_COLUMNS})
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       title = excluded.title,
       workspace_root = excluded.workspace_root,
       project_name = excluded.project_name,
       repo_root = excluded.repo_root,
       worktree_path = excluded.worktree_path,
       branch_name = excluded.branch_name,
       created_at = excluded.created_at,
       updated_at = excluded.updated_at,
       archived_at = excluded.archived_at,
       pinned_at = excluded.pinned_at,
       origin_json = excluded.origin_json,
       opened_at = excluded.opened_at,
       imported_from_json = excluded.imported_from_json,
       message_count = excluded.message_count,
       byte_size = excluded.byte_size,
       rev = sessions.rev + 1,
       activity_hashes = excluded.activity_hashes,
       record_json = excluded.record_json`
  ).run(
    row.id,
    row.title,
    row.workspaceRoot,
    row.projectName,
    row.repoRoot,
    row.worktreePath,
    row.gitBranch,
    row.createdAt,
    row.updatedAt,
    row.archivedAt,
    row.pinnedAt,
    row.originJson,
    row.openedAt,
    row.importedFromJson,
    row.messageCount,
    row.byteSize,
    row.rev,
    row.activityHashes,
    row.recordJson
  );
}

export function deleteSessionRow(db: DatabaseSync, id: string): void {
  prepared(db, "DELETE FROM sessions WHERE id = ?").run(id);
}

/** Stored message JSON in transcript order (for append-diffing a save). */
export function selectSessionMessageJsons(db: DatabaseSync, id: string): string[] {
  const rows = prepared(
    db,
    "SELECT message_json FROM messages WHERE session_id = ? ORDER BY seq ASC"
  ).all(id) as Array<{ message_json: string }>;
  return rows.map((row) => row.message_json);
}

export function selectSessionMessageJsonAt(
  db: DatabaseSync,
  id: string,
  seq: number
): string | undefined {
  const row = prepared(
    db,
    "SELECT message_json FROM messages WHERE session_id = ? AND seq = ?"
  ).get(id, seq) as { message_json: string } | undefined;
  return row?.message_json;
}

/** Number of stored message rows (`seq` runs 0..n-1); a keyed lookup, not a scan. */
export function selectSessionMessageCount(db: DatabaseSync, id: string): number {
  const row = prepared(
    db,
    "SELECT COALESCE(MAX(seq) + 1, 0) AS total FROM messages WHERE session_id = ?"
  ).get(id) as { total: number };
  return row.total;
}

export function deleteMessagesFrom(db: DatabaseSync, id: string, seq: number): void {
  prepared(db, "DELETE FROM messages WHERE session_id = ? AND seq >= ?").run(id, seq);
}

/** Write message rows: new positions are inserted, a stored position is overwritten. */
export function upsertMessages(db: DatabaseSync, id: string, rows: SessionMessageRow[]): void {
  const stmt = prepared(
    db,
    `INSERT INTO messages (session_id, seq, restore_index, order_value, role, created_at, message_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (session_id, seq) DO UPDATE SET
       restore_index = excluded.restore_index,
       order_value = excluded.order_value,
       role = excluded.role,
       created_at = excluded.created_at,
       message_json = excluded.message_json`
  );
  for (const row of rows) {
    stmt.run(id, row.seq, row.restoreIndex, row.orderValue, row.role, row.createdAt, row.json);
  }
}

/** A stored message row without its JSON. */
export type SessionMessageLayout = Omit<SessionMessageRow, "json">;

/** Index columns of the stored rows from `seq` on, in order; the (possibly large) JSON is not read. */
export function selectSessionMessageLayouts(
  db: DatabaseSync,
  id: string,
  seq: number
): SessionMessageLayout[] {
  const rows = prepared(
    db,
    `SELECT seq, restore_index, order_value, role, created_at FROM messages
     WHERE session_id = ? AND seq >= ? ORDER BY seq ASC`
  ).all(id, seq) as Array<{
    seq: number;
    restore_index: number | null;
    order_value: number;
    role: string;
    created_at: number;
  }>;
  return rows.map((row) => ({
    seq: row.seq,
    restoreIndex: row.restore_index,
    orderValue: row.order_value,
    role: row.role,
    createdAt: row.created_at
  }));
}

export function deleteAllMessages(db: DatabaseSync, id: string): void {
  prepared(db, "DELETE FROM messages WHERE session_id = ?").run(id);
}

export interface RestorableMessagePage {
  messages: Array<{ restoreIndex: number; json: string }>;
  olderAvailable: boolean;
}

type PageRow = {
  restore_index: number;
  order_value: number;
  message_json: string;
};

/**
 * The `selectPage` contract from a range query: the LAST `limit` restorable
 * messages with `order < beforeOrder`, in restore order, plus whether older
 * ones remain. `beforeOrder` is exclusive; Infinity pages from the top.
 */
export function selectMessagePage(
  db: DatabaseSync,
  id: string,
  beforeOrder: number,
  limit: number
): RestorableMessagePage {
  const cursor = Number.isFinite(beforeOrder) ? beforeOrder : null;
  const rows = (
    cursor === null
      ? (prepared(
          db,
          `SELECT restore_index, order_value, message_json FROM messages
             WHERE session_id = ? AND restore_index IS NOT NULL
             ORDER BY restore_index DESC LIMIT ?`
        ).all(id, limit) as PageRow[])
      : (prepared(
          db,
          `SELECT restore_index, order_value, message_json FROM messages
             WHERE session_id = ? AND restore_index IS NOT NULL AND order_value < ?
             ORDER BY restore_index DESC LIMIT ?`
        ).all(id, cursor, limit) as PageRow[])
  ).reverse();
  const messages = rows.map((row) => ({
    restoreIndex: row.restore_index,
    json: row.message_json
  }));
  const oldestOrder = messages[0] ? rows[0]!.order_value : undefined;
  const older =
    typeof oldestOrder === "number"
      ? prepared(
          db,
          "SELECT 1 AS present FROM messages WHERE session_id = ? AND restore_index IS NOT NULL AND order_value < ? LIMIT 1"
        ).get(id, oldestOrder)
      : undefined;
  return { messages, olderAvailable: older !== undefined };
}

export function getImportedFile(db: DatabaseSync, filePath: string): ImportedFileState | undefined {
  const record = prepared(
    db,
    "SELECT mtime_ms, size, needs_sanitize FROM session_imports WHERE path = ?"
  ).get(filePath) as { mtime_ms: number; size: number; needs_sanitize: number } | undefined;
  if (!record) return undefined;
  return {
    mtimeMs: record.mtime_ms,
    size: record.size,
    needsSanitize: record.needs_sanitize === 1
  };
}

export function recordImportedFile(
  db: DatabaseSync,
  filePath: string,
  state: ImportedFileState
): void {
  prepared(
    db,
    `INSERT INTO session_imports (path, mtime_ms, size, needs_sanitize) VALUES (?, ?, ?, ?)
     ON CONFLICT(path) DO UPDATE SET
       mtime_ms = excluded.mtime_ms,
       size = excluded.size,
       needs_sanitize = excluded.needs_sanitize`
  ).run(filePath, state.mtimeMs, state.size, state.needsSanitize ? 1 : 0);
}

/** Every `session_imports` row in one query, keyed by path (feed no longer preps per file). */
export function sessionImportsMap(db: DatabaseSync): Map<string, ImportedFileState> {
  const rows = prepared(
    db,
    "SELECT path, mtime_ms, size, needs_sanitize FROM session_imports"
  ).all() as
    | Array<{ path: string; mtime_ms: number; size: number; needs_sanitize: number }>
    | undefined;
  const map = new Map<string, ImportedFileState>();
  for (const row of rows ?? []) {
    map.set(row.path, {
      mtimeMs: row.mtime_ms,
      size: row.size,
      needsSanitize: row.needs_sanitize === 1
    });
  }
  return map;
}

/** Directory mtime of the last completed feed (undefined = scan it). */
export function getImportedDirMtime(db: DatabaseSync, dirPath: string): number | undefined {
  const record = prepared(db, "SELECT mtime_ms FROM session_import_dirs WHERE path = ?").get(
    dirPath
  ) as { mtime_ms: number } | undefined;
  return record?.mtime_ms;
}

export function recordImportedDir(db: DatabaseSync, dirPath: string, mtimeMs: number): void {
  prepared(
    db,
    `INSERT INTO session_import_dirs (path, mtime_ms) VALUES (?, ?)
     ON CONFLICT(path) DO UPDATE SET mtime_ms = excluded.mtime_ms`
  ).run(dirPath, mtimeMs);
}
