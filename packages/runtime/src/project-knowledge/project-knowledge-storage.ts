/** SQLite housekeeping shared by the index's write paths. */

import type { DatabaseSync } from "node:sqlite";

import { noteSuppressedError } from "../utils/unknown-error.js";

/** `fn` between BEGIN and COMMIT; any throw rolls back and rethrows. */
export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("BEGIN");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch (rollbackError) {
      noteSuppressedError("project-knowledge-storage.rollback", rollbackError, "probe");
    }
    throw error;
  }
}

/**
 * Free pages worth giving back (8 MB at the default 4 KiB page).
 * @provenance design
 */
const RECLAIM_THRESHOLD_PAGES = 2048;
/**
 * Bounds one reclaim to ~64 MB of file shrink so a pass never stalls on a huge backlog.
 * @provenance cap
 */
const RECLAIM_MAX_PAGES = 16384;

/**
 * Return free pages to the file. Deleted files leave pages on the freelist and
 * only an `auto_vacuum = INCREMENTAL` database can shrink without a full
 * VACUUM; on any other database the pragma does nothing.
 */
export function reclaimFreePages(db: DatabaseSync): void {
  const { freelist_count: free } = db.prepare("PRAGMA freelist_count").get() as {
    freelist_count: number;
  };
  if (free < RECLAIM_THRESHOLD_PAGES) return;
  db.exec(`PRAGMA incremental_vacuum(${RECLAIM_MAX_PAGES})`);
}
