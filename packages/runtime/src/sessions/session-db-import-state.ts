/** What the JSON import feed remembers: the files and directory mtimes it has read. */

import type { DatabaseSync } from "node:sqlite";

import { prepared } from "./session-db.js";

export interface ImportedFileState {
  mtimeMs: number;
  size: number;
  needsSanitize: boolean;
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
    Array<{ path: string; mtime_ms: number; size: number; needs_sanitize: number }> | undefined;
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
