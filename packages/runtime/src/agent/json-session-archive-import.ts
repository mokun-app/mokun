/**
 * One-shot import of the per-chat JSON archives into the session database,
 * run by the startup sweep (`sessions-json-import-v1`). It is the same import
 * as the sidebar listing's feed (`feedJsonSessions` / `importSessionFile`);
 * this module adds only the verdict per file: imported means the file's stat
 * is on record in `session_imports` and the database holds a row of its id.
 */
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { isValidSessionId } from "../chat/session-id.js";
import { isReadOnlyHandle } from "../utils/sqlite-file.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import {
  getImportedFile,
  openSessionDbFile,
  sessionDbPathFor,
  sessionRowExists
} from "./session-db.js";
import { feedJsonSessions, importSessionFile } from "./session-db-import.js";
import { readSessionData } from "./session-file-io.js";
import type { DatabaseSync } from "node:sqlite";

export interface JsonArchiveImportResult {
  /** Files whose chat is in the database and whose stat matches the import record. */
  imported: string[];
  /** Files that could not be imported (unreadable, invalid id, changed since). */
  unimported: string[];
}

function isImported(db: DatabaseSync, file: string): boolean {
  let stats: { mtimeMs: number; size: number };
  try {
    stats = statSync(file);
  } catch (error) {
    noteSuppressedError("json-session-archive-import.stat", error, "probe");
    return false;
  }
  const known = getImportedFile(db, file);
  if (!known || known.mtimeMs !== stats.mtimeMs || known.size !== stats.size) return false;
  const data = readSessionData(file, { quarantine: false });
  if (!data) return false;
  const id = isValidSessionId(data.id) ? data.id : path.basename(file, ".json");
  return isValidSessionId(id) && sessionRowExists(db, id);
}

/**
 * Import every listed archive file into the database of `sessionsDir` and
 * report which ones are safely in it. A busy database throws (the sweep stays
 * pending); a database from a newer Mokun is read-only and throws as well.
 */
export function importJsonSessionArchives(
  sessionsDir: string,
  files: readonly string[]
): JsonArchiveImportResult {
  const dbFile = sessionDbPathFor(sessionsDir);
  if (files.length === 0 || !existsSync(path.dirname(dbFile)))
    return { imported: [], unimported: [] };
  const db = openSessionDbFile(dbFile);
  try {
    if (isReadOnlyHandle(db)) throw new Error("session database is read-only (newer Mokun)");
    feedJsonSessions(db);
    const result: JsonArchiveImportResult = { imported: [], unimported: [] };
    for (const file of files) {
      // A directory the listing feed does not scan (a configured sessions path) is imported here.
      if (!getImportedFile(db, file)) importSessionFile(db, file, { quarantine: false });
      (isImported(db, file) ? result.imported : result.unimported).push(file);
    }
    return result;
  } finally {
    db.close();
  }
}
