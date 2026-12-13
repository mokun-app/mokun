/**
 * Moving session rows between databases — the backup path. A live WAL
 * database is never copied as files (three separate copies of db/-wal/-shm
 * tear, and a file dropped over a database a peer process has open corrupts
 * it): export takes a consistent `VACUUM INTO` snapshot, restore copies rows
 * into the destination inside one write transaction.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import {
  SESSION_COLUMNS,
  openSessionDbFile,
  sessionDbPathFor,
  withSessionTx
} from "./session-db.js";
import { importSessionFile } from "./session-db-import.js";
import { sessionTranscriptCache } from "./session-file-io.js";
import { snapshotInto } from "../utils/sqlite-file.js";

export interface SessionRestoreCounts {
  /** Ids written to the destination. */
  restored: string[];
  /** Ids the destination kept (merge: the local row wins). */
  kept: string[];
}

/** Write a consistent single-file snapshot of the database in `sessionsDir`; false without one. */
export function snapshotSessionDb(sessionsDir: string, destFile: string): boolean {
  const source = sessionDbPathFor(sessionsDir);
  if (!existsSync(source)) return false;
  const db = openSessionDbFile(source);
  try {
    snapshotInto(db, destFile);
  } finally {
    db.close();
  }
  return true;
}

/** Ids of the sessions the database in `sessionsDir` holds (empty without one). */
export function storedSessionIdsIn(sessionsDir: string): Set<string> {
  const file = sessionDbPathFor(sessionsDir);
  if (!existsSync(file)) return new Set();
  const db = openSessionDbFile(file);
  try {
    return new Set(
      (db.prepare("SELECT id FROM sessions").all() as Array<{ id: string }>).map((r) => r.id)
    );
  } finally {
    db.close();
  }
}

export interface RootlessSession {
  id: string;
  projectName: string | null;
}

/** The stored sessions of `sessionsDir`'s database that have no workspace root (empty without a database). */
export function rootlessSessionsIn(sessionsDir: string): RootlessSession[] {
  const file = sessionDbPathFor(sessionsDir);
  if (!existsSync(file)) return [];
  const db = openSessionDbFile(file);
  try {
    return (
      db
        .prepare(
          "SELECT id, project_name FROM sessions WHERE workspace_root IS NULL OR TRIM(workspace_root) = '' ORDER BY id"
        )
        .all() as Array<{ id: string; project_name: string | null }>
    ).map((row) => ({ id: row.id, projectName: row.project_name }));
  } finally {
    db.close();
  }
}

/**
 * Give the listed sessions that still have no root `root`, in one write
 * transaction (all or nothing). A session that has a root by now is left
 * alone, so a replay after a crash changes nothing twice. Returns the ids stamped.
 */
export function assignSessionRootIn(
  sessionsDir: string,
  ids: readonly string[],
  root: string
): string[] {
  const file = sessionDbPathFor(sessionsDir);
  if (ids.length === 0 || !existsSync(file)) return [];
  const db = openSessionDbFile(file);
  try {
    const stamped = withSessionTx(db, () => {
      const update = db.prepare(
        `UPDATE sessions SET workspace_root = ?, project_name = ?, rev = rev + 1
         WHERE id = ? AND (workspace_root IS NULL OR TRIM(workspace_root) = '')`
      );
      return ids.filter((id) => Number(update.run(root, path.basename(root), id).changes) > 0);
    });
    for (const id of stamped) sessionTranscriptCache.invalidate(id);
    return stamped;
  } finally {
    db.close();
  }
}

function copySession(db: DatabaseSync, id: string, rev: number | null): void {
  db.prepare(
    `INSERT INTO main.sessions (${SESSION_COLUMNS}) SELECT ${SESSION_COLUMNS} FROM backup.sessions WHERE id = ?`
  ).run(id);
  db.prepare(
    `INSERT INTO main.messages (session_id, seq, restore_index, order_value, role, created_at, message_json)
     SELECT session_id, seq, restore_index, order_value, role, created_at, message_json
     FROM backup.messages WHERE session_id = ?`
  ).run(id);
  // A replaced row must look new to every process's transcript cache.
  if (rev !== null) db.prepare("UPDATE main.sessions SET rev = ? WHERE id = ?").run(rev, id);
}

/**
 * Copy the rows of `snapshotFile` into the database of `sessionsDir`.
 * `merge` adds the sessions the destination lacks; `replace` overwrites the
 * ones with the same id. Sessions only the destination has are kept either way.
 */
export function restoreSessionRows(
  sessionsDir: string,
  snapshotFile: string,
  mode: "merge" | "replace"
): SessionRestoreCounts {
  // Migrate a private copy first so an older snapshot shares the column set.
  openSessionDbFile(snapshotFile).close();
  const db = openSessionDbFile(sessionDbPathFor(sessionsDir));
  const counts: SessionRestoreCounts = { restored: [], kept: [] };
  try {
    db.prepare("ATTACH DATABASE ? AS backup").run(snapshotFile);
    try {
      const ids = (db.prepare("SELECT id FROM backup.sessions").all() as Array<{ id: string }>).map(
        (row) => row.id
      );
      withSessionTx(db, () => {
        for (const id of ids) {
          const local = db.prepare("SELECT rev FROM main.sessions WHERE id = ?").get(id) as
            | { rev: number }
            | undefined;
          if (local && mode === "merge") {
            counts.kept.push(id);
            continue;
          }
          if (local) db.prepare("DELETE FROM main.sessions WHERE id = ?").run(id);
          copySession(db, id, local ? local.rev + 1 : null);
          counts.restored.push(id);
        }
      });
    } finally {
      db.exec("DETACH DATABASE backup");
    }
  } finally {
    db.close();
  }
  return counts;
}

/**
 * Replace-import session JSON files that sit in `sessionsDir` and that the
 * restored snapshot did not carry (backups from before the database, or taken
 * between a save and the snapshot). The file's content wins over a row of the
 * same id, unlike the list feed. Returns the ids actually written.
 */
export function replaceSessionsFromFiles(sessionsDir: string, files: string[]): string[] {
  if (files.length === 0) return [];
  const db = openSessionDbFile(sessionDbPathFor(sessionsDir));
  try {
    return files
      .filter((file) => importSessionFile(db, file, { replace: true }))
      .map((file) => path.basename(file, ".json"));
  } finally {
    db.close();
  }
}
