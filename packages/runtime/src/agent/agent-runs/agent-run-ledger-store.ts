// ── Agent run ledger storage ────────────────────────────────────────────────
// The ledger lives in one SQLite file that every runtime of the app opens
// (WAL): the database, not the code, keeps their writes from overwriting each
// other. This module owns the file's location, schema, open, and the mapping
// between a `LedgerRun` and its row.
import { existsSync, renameSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { isReadOnlyHandle, openGuardedSqlite } from "../../utils/sqlite-file.js";
import { recordStorageEvent } from "../../utils/sqlite-storage-events.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";

import { importLegacyLedger, legacyLedgerPath } from "./agent-run-ledger-import.js";
import { RUN_COLUMN_DDL } from "./agent-run-ledger-rows.js";

/** Highest `user_version` this build writes. */
const LEDGER_SCHEMA_VERSION = 2;

/** @provenance cap Files remembered per folder trigger; the oldest forgotten first. */
export const MAX_SEEN_PER_TRIGGER = 5000;

export function ledgerDbPath(configDir: string): string {
  return path.join(configDir, "agent-runs", "ledger.db");
}

/** Keep the newest `MAX_SEEN_PER_TRIGGER` files of one trigger; the oldest recorded go first. */
export function capSeenFiles(db: DatabaseSync, triggerKey: string): void {
  db.prepare(
    `DELETE FROM seen_files WHERE rowid IN (
       SELECT rowid FROM seen_files WHERE trigger_key = ?1 ORDER BY rowid
       LIMIT MAX(0, (SELECT COUNT(*) FROM seen_files WHERE trigger_key = ?1) - ?2))`
  ).run(triggerKey, MAX_SEEN_PER_TRIGGER);
}

function createSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS runs (session_id TEXT PRIMARY KEY, ${RUN_COLUMN_DDL});
    CREATE INDEX IF NOT EXISTS runs_by_agent ON runs (project_root, agent, started_at DESC);
    CREATE INDEX IF NOT EXISTS runs_live ON runs (status) WHERE status IN ('running', 'waiting');
    CREATE TABLE IF NOT EXISTS schedule_cursors (
      project_root TEXT NOT NULL, agent TEXT NOT NULL, trigger_key TEXT NOT NULL, at TEXT NOT NULL,
      PRIMARY KEY (project_root, agent, trigger_key)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS seen_files (
      trigger_key TEXT NOT NULL, file TEXT NOT NULL, size INTEGER NOT NULL, mtime_ms REAL NOT NULL,
      PRIMARY KEY (trigger_key, file));
    CREATE INDEX IF NOT EXISTS seen_files_by_trigger ON seen_files (trigger_key);
    CREATE TABLE IF NOT EXISTS same_chats (
      project_root TEXT NOT NULL, agent TEXT NOT NULL, session_id TEXT NOT NULL,
      PRIMARY KEY (project_root, agent)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS grant_use (
      project_root TEXT NOT NULL, agent TEXT NOT NULL, rule TEXT NOT NULL, at INTEGER NOT NULL,
      PRIMARY KEY (project_root, agent, rule)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS allowed_reads (
      project_root TEXT NOT NULL, agent TEXT NOT NULL, hits TEXT NOT NULL,
      PRIMARY KEY (project_root, agent)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS pauses (
      pause_key TEXT PRIMARY KEY, paused INTEGER NOT NULL, at INTEGER NOT NULL) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS due_occurrences (
      project_root TEXT NOT NULL, agent TEXT NOT NULL, trigger_key TEXT NOT NULL, target TEXT NOT NULL,
      kind TEXT NOT NULL, due_at INTEGER NOT NULL, attempts INTEGER NOT NULL,
      next_attempt_at INTEGER NOT NULL, last_reason TEXT,
      size INTEGER, mtime_ms REAL, looked_at INTEGER,
      PRIMARY KEY (project_root, agent, trigger_key, target)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS folder_baselines (
      trigger_key TEXT PRIMARY KEY, at INTEGER NOT NULL) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS pull_request_watches (
      trigger_key TEXT PRIMARY KEY, watch TEXT NOT NULL) WITHOUT ROWID;
  `);
}

/**
 * Pragmas, then — in one write transaction, so two runtimes opening a new
 * file together do it once — the schema and the import of the JSON ledger
 * older builds kept.
 */
function setUp(db: DatabaseSync, configDir: string): void {
  try {
    db.exec("PRAGMA journal_mode = WAL");
  } catch (error) {
    // A peer's first open switches the mode at the same moment; its result is the one we want.
    noteSuppressedError("agent-run-ledger-store.wal", error, "probe");
  }
  db.exec("PRAGMA synchronous = NORMAL");
  db.exec("BEGIN IMMEDIATE");
  try {
    const found = (db.prepare("PRAGMA user_version").get() as { user_version: number })
      .user_version;
    if (found < LEDGER_SCHEMA_VERSION) {
      createSchema(db);
      if (found === 0) {
        importLegacyLedger(db, legacyLedgerPath(configDir), (key) => capSeenFiles(db, key));
      }
      db.exec(`PRAGMA user_version = ${LEDGER_SCHEMA_VERSION}`);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  setLegacyAside(legacyLedgerPath(configDir));
}

/** The JSON ledger is now data of the database: moved aside, never deleted, never read again. */
function setLegacyAside(file: string): void {
  if (!existsSync(file)) return;
  try {
    renameSync(file, `${file}.imported-${Date.now()}`);
  } catch (error) {
    noteSuppressedError("agent-run-ledger-store.legacy-aside", error, "probe");
  }
}

/**
 * The ledger database. A file that cannot be opened (or that a newer Mokun
 * wrote) leaves this process with a ledger in memory: runs still work, they
 * just do not outlive it. The user hears about it through the storage events.
 */
export function openLedgerDb(configDir: string): DatabaseSync {
  const file = ledgerDbPath(configDir);
  try {
    const db = openGuardedSqlite(file, {
      label: "agent-ledger",
      schemaVersion: LEDGER_SCHEMA_VERSION,
      setup: (handle) => setUp(handle, configDir)
    });
    if (!isReadOnlyHandle(db)) return db;
    db.close();
  } catch (error) {
    noteSuppressedError("agent-run-ledger-store.open", error, "best-effort");
    recordStorageEvent(
      {
        kind: "database_migration_failed",
        database: path.basename(file),
        error: unknownErrorMessage(error)
      },
      file
    );
  }
  const memory = new DatabaseSync(":memory:");
  createSchema(memory);
  return memory;
}
