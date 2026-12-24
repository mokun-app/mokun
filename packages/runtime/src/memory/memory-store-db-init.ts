import type { DatabaseSync } from "node:sqlite";
import {
  ADDED_MEMORY_COLUMNS,
  MEMORIES_TABLE_BODY,
  MEMORY_EMBEDDINGS_MODEL_INDEX,
  MEMORY_EMBEDDINGS_TABLE_BODY
} from "./memory-store-schema.js";
import { initializeMemoryDeletions } from "./memory-deletions.js";
import { retireOrphanedVersions } from "./memory-store-history.js";
import { configureMemoryAutoVacuum } from "./memory-store-vacuum.js";
import { reportMigrationFailure } from "../utils/sqlite-file.js";

/**
 * `PRAGMA user_version` of the memory database. A file with a `memories` table
 * and version 0 was written before the version existed, in a shape this Mokun
 * does not convert: it is reported and left as it is (`rejectUnversionedDatabase`).
 * @provenance contract
 */
export const MEMORY_DB_SCHEMA_VERSION = 1;

export type MemoryDbInitState = {
  ftsAvailable: boolean;
};

export function initializeMemoryDatabase(db: DatabaseSync, state: MemoryDbInitState): void {
  const fresh = !tableExists(db, "memories");
  if (!fresh) rejectUnversionedDatabase(db);
  // auto_vacuum must be set before the first table exists; on populated DBs
  // this only sticks after a later VACUUM (see reclaimMemoryDatabaseSpace).
  configureMemoryAutoVacuum(db);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  // Stamped before the first table, so a setup that dies midway is never taken for an old file.
  if (fresh) db.exec(`PRAGMA user_version = ${MEMORY_DB_SCHEMA_VERSION};`);

  db.exec(`CREATE TABLE IF NOT EXISTS memories ${MEMORIES_TABLE_BODY};`);
  initializeMemoryDeletions(db);
  if (!fresh) {
    addMissingMemoryColumns(db);
    retireOrphanedVersions(db, Date.now());
  }

  db.exec(`CREATE INDEX IF NOT EXISTS idx_memories_workspace ON memories(workspace_hash);`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_memories_category ON memories(category);`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_memories_topic ON memories(topic);`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_memories_confidence ON memories(confidence);`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_memories_created ON memories(created_at DESC);`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_memories_source ON memories(source);`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_memories_state ON memories(state);`);

  db.exec(
    `CREATE VIEW IF NOT EXISTS live_memories AS SELECT * FROM memories WHERE state = 'live';`
  );

  dropJsonEmbeddings(db);
  db.exec(`CREATE TABLE IF NOT EXISTS memory_embeddings ${MEMORY_EMBEDDINGS_TABLE_BODY};`);
  db.exec(MEMORY_EMBEDDINGS_MODEL_INDEX);

  initializeFts(db, state);
}

/**
 * A database with rows but no version is from a release whose table shapes are
 * no longer converted. Nothing is written before this throws; the caller runs
 * without memory and the user gets the storage notice.
 */
function rejectUnversionedDatabase(db: DatabaseSync): void {
  if (userVersionOf(db) >= MEMORY_DB_SCHEMA_VERSION) return;
  const error = new Error(
    "its format is from an older release that this version no longer reads (database version 0)"
  );
  reportMigrationFailure(db, error);
  throw error;
}

/**
 * Vectors are derived from the memory text: a table that still holds JSON text
 * in `vector_json` is dropped and `backfillMissing` embeds those memories again.
 */
function dropJsonEmbeddings(db: DatabaseSync): void {
  db.exec("DROP TABLE IF EXISTS memory_embeddings_migration;");
  const columns = columnNames(db, "memory_embeddings");
  if (columns.has("vector_json") && !columns.has("vector")) {
    db.exec("DROP TABLE memory_embeddings;");
  }
}

function addMissingMemoryColumns(db: DatabaseSync): void {
  const columns = columnNames(db, "memories");
  for (const [name, definition] of ADDED_MEMORY_COLUMNS) {
    if (!columns.has(name)) db.exec(`ALTER TABLE memories ADD COLUMN ${name} ${definition};`);
  }
}

function columnNames(db: DatabaseSync, table: "memories" | "memory_embeddings"): Set<string> {
  return new Set(
    (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map(
      (column) => column.name
    )
  );
}

function userVersionOf(db: DatabaseSync): number {
  return (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
}

function tableExists(db: DatabaseSync, name: string): boolean {
  return !!db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
}

/**
 * Set up the FTS5 full-text index (external-content table kept in sync via
 * triggers). BM25-ranked search beats the legacy LIKE scan on both recall
 * (token-level matching) and ranking quality. Best-effort: if the bundled
 * SQLite was compiled without FTS5, search transparently falls back to LIKE.
 */
export function initializeFts(db: DatabaseSync, state: MemoryDbInitState): void {
  try {
    db.exec("PRAGMA recursive_triggers = ON;");

    const existed = tableExists(db, "memories_fts");

    db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
        topic, content, tags,
        content='memories', content_rowid='rowid',
        tokenize='porter unicode61'
      );
    `);
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS memories_fts_ai AFTER INSERT ON memories BEGIN
        INSERT INTO memories_fts(rowid, topic, content, tags)
        VALUES (new.rowid, new.topic, new.content, new.tags);
      END;
    `);
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS memories_fts_ad AFTER DELETE ON memories BEGIN
        INSERT INTO memories_fts(memories_fts, rowid, topic, content, tags)
        VALUES ('delete', old.rowid, old.topic, old.content, old.tags);
      END;
    `);
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS memories_fts_au AFTER UPDATE ON memories BEGIN
        INSERT INTO memories_fts(memories_fts, rowid, topic, content, tags)
        VALUES ('delete', old.rowid, old.topic, old.content, old.tags);
        INSERT INTO memories_fts(rowid, topic, content, tags)
        VALUES (new.rowid, new.topic, new.content, new.tags);
      END;
    `);

    if (!existed) db.exec("INSERT INTO memories_fts(memories_fts) VALUES('rebuild');");

    state.ftsAvailable = true;
  } catch {
    state.ftsAvailable = false;
  }
}
