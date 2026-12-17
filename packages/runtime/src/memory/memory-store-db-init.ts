import type { DatabaseSync } from "node:sqlite";
import {
  MEMORIES_COLUMNS,
  MEMORIES_TABLE_BODY,
  MEMORY_EMBEDDINGS_MODEL_INDEX,
  MEMORY_EMBEDDINGS_TABLE_BODY
} from "./memory-store-schema.js";
import { configureMemoryAutoVacuum } from "./memory-store-vacuum.js";
import { backupBeforeMigration, reportMigrationFailure } from "../utils/sqlite-file.js";
import { noteSuppressedError, toError, unknownErrorMessage } from "../utils/unknown-error.js";

/**
 * `PRAGMA user_version` of the memory database. 0 is every database written
 * before the version existed, whatever shape it has (old category CHECK, no
 * lifecycle columns, partly migrated); 1 means the shape migrations below
 * completed.
 * @provenance contract
 */
export const MEMORY_DB_SCHEMA_VERSION = 1;

export type MemoryDbInitState = {
  ftsAvailable: boolean;
};

export function initializeMemoryDatabase(db: DatabaseSync, state: MemoryDbInitState): void {
  // auto_vacuum must be set before the first table exists; on populated DBs
  // this only sticks after a later VACUUM (see reclaimMemoryDatabaseSpace).
  configureMemoryAutoVacuum(db);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");

  db.exec(`CREATE TABLE IF NOT EXISTS memories ${MEMORIES_TABLE_BODY};`);
  const shapeMigrated = migrateLegacyShapes(db);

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
  if (shapeMigrated) db.exec(`PRAGMA user_version = ${MEMORY_DB_SCHEMA_VERSION};`);
}

/**
 * Vectors are derived from the memory text: a table that still holds JSON text
 * in `vector_json` is dropped and `backfillMissing` embeds those memories again.
 */
function dropJsonEmbeddings(db: DatabaseSync): void {
  db.exec("DROP TABLE IF EXISTS memory_embeddings_migration;");
  const columns = new Set(
    (db.prepare("PRAGMA table_info(memory_embeddings)").all() as Array<{ name: string }>).map(
      (column) => column.name
    )
  );
  if (columns.has("vector_json") && !columns.has("vector")) {
    db.exec("DROP TABLE memory_embeddings;");
  }
}

function userVersionOf(db: DatabaseSync): number {
  return (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
}

/** A `memories` table from before the "preference" category or the lifecycle columns. */
function hasLegacyShape(db: DatabaseSync): boolean {
  const row = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'memories'")
    .get() as { sql?: string } | undefined;
  if (!row?.sql) return false;
  const present = tableColumnNames(db);
  return !row.sql.includes("'preference'") || LIFECYCLE_COLUMNS.some((c) => !present.has(c.name));
}

/**
 * Bring the table to the current shape and stamp the version. A table that
 * needs rewriting is copied first (`.pre-migration`); when the copy cannot be
 * made or a step fails, the table stays as it was, the version stays unstamped
 * (the next open retries) and the user is told. True when the shape is current.
 */
function migrateLegacyShapes(db: DatabaseSync): boolean {
  if (userVersionOf(db) >= MEMORY_DB_SCHEMA_VERSION) return true;
  let backup: string | undefined;
  let backupFailure: Error | undefined;
  if (hasLegacyShape(db)) {
    try {
      backup = backupBeforeMigration(db);
    } catch (error) {
      backupFailure = toError(error);
      console.error(
        "[memory] no backup before migration, table rebuild skipped:",
        backupFailure.message
      );
    }
  }
  // Without a copy the rebuild waits; the lifecycle columns still go in (additive, one
  // transaction), because the store cannot query without them.
  const rebuildFailure = backupFailure ?? migrateCategoryConstraint(db);
  const lifecycleFailure = migrateLifecycleState(db);
  const failure = rebuildFailure ?? lifecycleFailure;
  if (failure === undefined) return true;
  reportMigrationFailure(db, failure, backup);
  return false;
}

/**
 * Widen the category CHECK constraint on databases created before the
 * "preference" category existed. SQLite cannot alter a CHECK constraint, so
 * the table is rebuilt (copy → drop → rename); indexes and FTS triggers are
 * recreated right after by the normal initialize() flow, and an existing FTS
 * index is rebuilt in the same transaction because the copy reassigns rowids. On any failure the old
 * table stays untouched and the error is returned (undefined when it worked).
 */
export function migrateCategoryConstraint(db: DatabaseSync): Error | undefined {
  try {
    const row = db
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'memories'")
      .get() as { sql?: string } | undefined;
    if (!row?.sql || row.sql.includes("'preference'")) return undefined;

    db.exec("PRAGMA foreign_keys = OFF;");
    try {
      db.exec("BEGIN IMMEDIATE;");
      const present = tableColumnNames(db);
      const carried = LIFECYCLE_COLUMNS.filter((column) => present.has(column.name));
      const columns = [MEMORIES_COLUMNS, ...carried.map((column) => column.name)].join(", ");
      db.exec(`CREATE TABLE memories_migration ${MEMORIES_TABLE_BODY};`);
      for (const column of carried) {
        db.exec(`ALTER TABLE memories_migration ADD COLUMN ${column.name} ${column.definition};`);
      }
      db.exec(`INSERT INTO memories_migration (${columns}) SELECT ${columns} FROM memories;`);
      db.exec("DROP TABLE memories;");
      db.exec("ALTER TABLE memories_migration RENAME TO memories;");
      if (tableExists(db, "memories_fts")) {
        db.exec("INSERT INTO memories_fts(memories_fts) VALUES('rebuild');");
      }
      db.exec("COMMIT;");
    } catch (error) {
      try {
        db.exec("ROLLBACK;");
      } catch (error) {
        // No open transaction — nothing to roll back.
        noteSuppressedError("memory-store-db-init.migrateCategoryConstraint", error, "probe");
      }
      throw error;
    } finally {
      db.exec("PRAGMA foreign_keys = ON;");
    }
    return undefined;
  } catch (error) {
    console.error(
      "[memory] category migration failed (preference saves will be rejected):",
      unknownErrorMessage(error)
    );
    return toError(error);
  }
}

/** Lifecycle columns added after the table was first created; a table rebuild must carry them. */
const LIFECYCLE_COLUMNS = [
  {
    name: "state",
    definition: "TEXT NOT NULL DEFAULT 'live' CHECK(state IN ('live', 'superseded', 'deleted'))"
  },
  { name: "deleted_at", definition: "INTEGER" }
] as const;

function tableExists(db: DatabaseSync, name: string): boolean {
  return !!db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
}

function tableColumnNames(db: DatabaseSync): Set<string> {
  const columns = db.prepare("PRAGMA table_info(memories)").all() as Array<{ name: string }>;
  return new Set(columns.map((column) => column.name));
}

/**
 * Add the explicit lifecycle `state`/`deleted_at` columns and backfill the
 * former `confidence = 0` tombstone convention onto them. One write
 * transaction, with every column probed under the lock: a peer process that
 * opens the same database concurrently waits, then finds the work done, and an
 * interrupted earlier attempt can never leave a half-migrated table behind.
 * Runs after {@link migrateCategoryConstraint} so a table rebuilt for the
 * category widening still receives the columns.
 */
export function migrateLifecycleState(db: DatabaseSync): Error | undefined {
  try {
    db.exec("BEGIN IMMEDIATE;");
    try {
      const present = tableColumnNames(db);
      for (const column of LIFECYCLE_COLUMNS) {
        if (!present.has(column.name)) {
          db.exec(`ALTER TABLE memories ADD COLUMN ${column.name} ${column.definition};`);
        }
      }
      if (!present.has("state")) {
        db.prepare(
          "UPDATE memories SET state = 'superseded', deleted_at = last_validated_at WHERE confidence <= 0.01 AND supersedes IS NOT NULL"
        ).run();
        db.prepare(
          "UPDATE memories SET state = 'deleted', deleted_at = last_validated_at WHERE confidence <= 0.01 AND supersedes IS NULL"
        ).run();
      }
      db.exec("COMMIT;");
    } catch (error) {
      try {
        db.exec("ROLLBACK;");
      } catch (rollbackError) {
        noteSuppressedError("memory-store-db-init.migrateLifecycleState", rollbackError, "probe");
      }
      throw error;
    }
    return undefined;
  } catch (error) {
    console.error(
      "[memory] lifecycle-state migration failed (records treated as live):",
      unknownErrorMessage(error)
    );
    return toError(error);
  }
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
