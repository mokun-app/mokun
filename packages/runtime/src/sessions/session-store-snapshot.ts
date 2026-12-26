/**
 * Reading one chat's row and transcript: the row (imported from its archive
 * file on first sight), its revision for the transcript caches, and a
 * consistent row + messages snapshot.
 */

import { existsSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import type { SessionData } from "./session-data.js";
import { findSessionFile } from "./session-file-io.js";
import { getSessionRow, isBusyError, withReadTx, type SessionRow } from "./session-db.js";
import { readStoredTranscriptIn } from "./session-store-write.js";
import { adoptStoredMessages } from "./session-prepared-messages.js";
import { importSessionFile } from "./session-db-import.js";

/**
 * The row for `id`, importing its JSON archive file first when the database
 * has never seen it (restored backups, older peers, test fixtures).
 */
export function resolveRow(db: DatabaseSync, id: string): SessionRow | undefined {
  const row = getSessionRow(db, id);
  if (row) return row;
  const source = findSessionFile(id);
  if (source && existsSync(source)) {
    importSessionFile(db, source);
    return getSessionRow(db, id);
  }
  return undefined;
}

/** A revision supplier for the transcript caches (null = row gone). */
export function rowVersion(db: DatabaseSync, id: string) {
  return () => {
    const row = getSessionRow(db, id);
    // `rev` restarts at 1 for a re-created chat, so a peer's delete + re-create
    // is told apart by creation time and size, as `sameGeneration` does.
    return row
      ? { signature: `${row.rev}:${row.createdAt}:${row.byteSize}`, bytes: row.byteSize }
      : null;
  };
}

/** Row and parsed messages as of the current transaction (throws on a corrupt transcript). */
function readSnapshotIn(
  db: DatabaseSync,
  id: string
): { row: SessionRow; messages: SessionData["messages"] } | null {
  const stored = readStoredTranscriptIn(db, id);
  if (!stored) return null;
  const jsons = stored.jsons();
  const messages = parseStoredMessages(jsons);
  // Their stored JSON is known: a save of these messages as they are rewrites nothing.
  adoptStoredMessages(messages, jsons, stored.origin);
  return { row: stored.row, messages };
}

export function parseStoredMessages(messageJsons: string[]): SessionData["messages"] {
  return messageJsons.map((json) => JSON.parse(json) as SessionData["messages"][number]);
}

/**
 * Row and messages under one read snapshot — two bare SELECTs can straddle
 * another process's commit (code + chat runtimes share the database).
 */
export function readRowSnapshot(
  db: DatabaseSync,
  id: string
): { row: SessionRow; messages: SessionData["messages"] } | null {
  try {
    return withReadTx(db, () => readSnapshotIn(db, id));
  } catch (error) {
    if (isBusyError(error)) throw error;
    console.error(`[session] Corrupt stored transcript: ${id}`, error);
    return null;
  }
}

export function readSnapshotOrLog(
  db: DatabaseSync,
  id: string
): ReturnType<typeof readRowSnapshot> {
  const snapshot = readRowSnapshot(db, id);
  if (!snapshot) console.error(`[session] Corrupt session record: ${id}`);
  return snapshot;
}
