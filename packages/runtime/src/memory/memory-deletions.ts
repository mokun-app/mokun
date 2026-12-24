/**
 * The record of memories that were deleted for good: their ids and nothing
 * else. A merge of another copy of the database skips these ids, so a memory
 * the user removed does not come back from an older backup.
 *
 * The database writes it itself (triggers), so every way a row leaves the
 * table is recorded, and an id that is stored again leaves the list.
 *
 * Invariant: an id leaves the list only by being stored again. No age or count
 * bound is safe, because a backup of any age that still carries the memory can
 * be merged at any later time. The cost is one row of about 35 bytes on disk per memory
 * ever deleted for good.
 */

import type { DatabaseSync } from "node:sqlite";

export const DELETED_MEMORY_TABLE = "deleted_memory_ids";

export function initializeMemoryDeletions(db: DatabaseSync): void {
  db.exec(
    `CREATE TABLE IF NOT EXISTS ${DELETED_MEMORY_TABLE} (id TEXT PRIMARY KEY) WITHOUT ROWID;`
  );
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS memories_deletion_recorded AFTER DELETE ON memories BEGIN
      INSERT OR IGNORE INTO ${DELETED_MEMORY_TABLE} (id) VALUES (old.id);
    END;
  `);
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS memories_deletion_withdrawn AFTER INSERT ON memories BEGIN
      DELETE FROM ${DELETED_MEMORY_TABLE} WHERE id = new.id;
    END;
  `);
}

/**
 * Take over the deletions of the attached database `incoming` and fill
 * `newIds` with the memories it holds that may be added here: unknown to this
 * database, not deleted on either side, and not an earlier version of a
 * memory deleted on either side.
 */
export function selectMergeableMemories(db: DatabaseSync, newIds: string): void {
  db.exec(
    `INSERT OR IGNORE INTO main.${DELETED_MEMORY_TABLE} (id)
     SELECT id FROM incoming.${DELETED_MEMORY_TABLE}
     WHERE id NOT IN (SELECT id FROM main.memories)`
  );
  db.exec(
    `INSERT OR IGNORE INTO main.${DELETED_MEMORY_TABLE} (id)
     WITH RECURSIVE gone(id) AS (
       SELECT id FROM main.${DELETED_MEMORY_TABLE}
       UNION
       SELECT older.id FROM incoming.memories AS older JOIN gone ON older.supersedes = gone.id
       WHERE older.state = 'superseded'
     )
     SELECT id FROM gone WHERE id NOT IN (SELECT id FROM main.memories)`
  );
  db.exec(
    `CREATE TABLE ${newIds} AS SELECT id FROM incoming.memories
     WHERE id NOT IN (SELECT id FROM main.memories)
       AND id NOT IN (SELECT id FROM main.${DELETED_MEMORY_TABLE})`
  );
}

/** A copied record may name one that was not copied because it was deleted. */
export function unlinkMissingSuccessors(db: DatabaseSync, newIds: string): void {
  db.exec(
    `UPDATE main.memories SET supersedes = NULL
     WHERE id IN (SELECT id FROM ${newIds})
       AND supersedes IS NOT NULL
       AND supersedes NOT IN (SELECT id FROM main.memories)`
  );
}
