/**
 * Adding the memories another copy of the database holds to this one. A record
 * this database already has (live, replaced or deleted) stays as it is here,
 * and one deleted for good is not added again (`memory-deletions.ts`).
 */
import { DatabaseSync } from "node:sqlite";

import { SQLITE_BUSY_TIMEOUT_MS, rowsOf } from "../utils/sqlite-file.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { selectMergeableMemories, unlinkMissingSuccessors } from "./memory-deletions.js";
import { MEMORY_DB_SCHEMA_VERSION } from "./memory-store-db-init.js";
import { retireOrphanedVersions } from "./memory-store-history.js";
import { MemoryStore } from "./memory-store.js";

const NEW_IDS = "temp.merged_memory_ids";

function columnsOf(db: DatabaseSync, schema: string, table: string): string[] {
  return rowsOf<{ name: string }>(db.prepare(`PRAGMA ${schema}.table_info(${table})`)).map(
    (column) => column.name
  );
}

function copyNewRows(db: DatabaseSync, table: string, idColumn: string): void {
  const incoming = new Set(columnsOf(db, "incoming", table));
  const list = columnsOf(db, "main", table)
    .filter((column) => incoming.has(column))
    .join(", ");
  db.exec(
    `INSERT OR IGNORE INTO main.${table} (${list}) SELECT ${list} FROM incoming.${table}
     WHERE ${idColumn} IN (SELECT id FROM ${NEW_IDS})`
  );
}

function mergeAttached(db: DatabaseSync): number {
  db.exec("BEGIN IMMEDIATE");
  try {
    // A replaced record may be inserted before the one it names.
    db.exec("PRAGMA defer_foreign_keys = ON");
    selectMergeableMemories(db, NEW_IDS);
    const { added } = db.prepare(`SELECT COUNT(*) AS added FROM ${NEW_IDS}`).get() as {
      added: number;
    };
    copyNewRows(db, "memories", "id");
    copyNewRows(db, "memory_embeddings", "memory_id");
    unlinkMissingSuccessors(db, NEW_IDS);
    // Earlier versions of a record deleted here must not come back as history.
    retireOrphanedVersions(db, Date.now());
    db.exec(`DROP TABLE ${NEW_IDS}`);
    db.exec("COMMIT");
    return added;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

/**
 * Merge `sourceFile` (already in the current schema) into the database at
 * `destFile`. Returns the number of memories added, or null when the local
 * database cannot be written by this version and was left alone.
 */
export function mergeMemoryDatabase(destFile: string, sourceFile: string): number | null {
  try {
    new MemoryStore({ dbPath: destFile }).close();
  } catch (error) {
    noteSuppressedError("memory-store-merge.openLocal", error, "best-effort");
    return null;
  }
  const db = new DatabaseSync(destFile);
  try {
    db.exec(`PRAGMA busy_timeout = ${SQLITE_BUSY_TIMEOUT_MS}; PRAGMA foreign_keys = ON;`);
    db.exec("PRAGMA recursive_triggers = ON;");
    const { user_version } = db.prepare("PRAGMA user_version").get() as { user_version: number };
    if (user_version > MEMORY_DB_SCHEMA_VERSION) return null;
    db.prepare("ATTACH DATABASE ? AS incoming").run(sourceFile);
    try {
      return mergeAttached(db);
    } finally {
      db.exec("DETACH DATABASE incoming");
    }
  } finally {
    db.close();
  }
}
