/**
 * Keeps the SQLite write-ahead log bounded. A reader that holds the database open (the
 * app's repo map reads it while the server writes) stops a PASSIVE checkpoint from restarting
 * the log, and a hard abort leaves whatever the log held; either way the file only grows.
 */

import * as fs from 'fs';
import { SqliteDatabase } from './sqlite-adapter';

/**
 * Largest write-ahead log kept after a checkpoint, and the size at which opening a database
 * folds a left-over log back in.
 */
export const WAL_SIZE_LIMIT_BYTES = 64 * 1024 * 1024;

/** Cap the log file's size once a checkpoint has emptied it. */
export function limitWalSize(db: SqliteDatabase): void {
  db.pragma(`journal_size_limit = ${WAL_SIZE_LIMIT_BYTES}`);
}

/**
 * Fold the log into the database file and give its space back. TRUNCATE waits (within the
 * busy timeout) for readers to finish; when one does not, PASSIVE still folds what no reader
 * needs. Never throws: a checkpoint is maintenance, not correctness.
 */
export function checkpointWal(db: SqliteDatabase): void {
  for (const mode of ['TRUNCATE', 'PASSIVE']) {
    try {
      const row = db.pragma(`wal_checkpoint(${mode})`) as { busy?: number } | undefined;
      if (!row || row.busy !== 1) return;
    } catch {
      return;
    }
  }
}

/** On open: a log left by an aborted process beyond the limit is folded in before any work. */
export function healWal(
  db: SqliteDatabase,
  dbPath: string,
  limitBytes: number = WAL_SIZE_LIMIT_BYTES
): void {
  let size = 0;
  try {
    size = fs.statSync(`${dbPath}-wal`).size;
  } catch {
    return;
  }
  if (size > limitBytes) checkpointWal(db);
}
