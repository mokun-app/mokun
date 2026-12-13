import { assertValidSessionId, isValidSessionId } from "../chat/session-id.js";
import { redactSessionRecordForPersistence } from "../utils/settings-redaction.js";
import type { AppSettings } from "./theme-settings.js";
import type { StoreMessage } from "./agent-store-types.js";
import type { SessionData, SessionSaveState } from "./session-data.js";
import { sessionTranscriptCache } from "./session-file-io.js";
import {
  ensureSessionDb,
  getSessionRow,
  selectMessagePage,
  sessionRowExists
} from "./session-db.js";
import { assembleSessionData, assembleSessionMetadata } from "./session-db-record.js";
import { planPersist, writePlanned } from "./session-store-write.js";
import {
  prepareRedactedTranscript,
  prepareTranscript,
  transcriptActivity
} from "./session-prepared-messages.js";
import { listStoredSessions, type SessionMeta } from "./session-list-store.js";
import { applySessionFiling } from "./session-list-filing.js";
import { restoreMessageAs } from "./session-restore.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { buildPersistedSession } from "./session-store-persisted.js";
import {
  parseStoredMessages,
  readRowSnapshot,
  readSnapshotOrLog,
  resolveRow,
  rowVersion
} from "./session-store-snapshot.js";
import { applyPendingSourceSanitize } from "./session-store-sanitize.js";
import { truncate } from "../utils/text-utils.js";
export type { SessionMeta } from "./session-list-store.js";
export { getSessionSearchDirs, getSessionsDir } from "./session-file-io.js";
export { sanitizeSavedSessions } from "./session-store-sanitize.js";
export type { SessionData, SessionSaveState } from "./session-data.js";

/**
 * Save `state` as chat `id`. The merge over the persisted record and the
 * transcript diff are planned from a read snapshot and applied under the write
 * lock only while the chat is unchanged; a peer process that saved the same
 * chat in between makes the plan run again from the locked state, so a stale
 * merge never overwrites it and `rev` never repeats.
 */
export function saveSession(
  id: string,
  state: SessionSaveState,
  settings: AppSettings,
  workspaceRoot?: string
): void {
  assertValidSessionId(id);
  const db = ensureSessionDb();
  resolveRow(db, id); // imports an archive copy first, in its own transaction
  const transcript = prepareRedactedTranscript(state.messages);
  const { messages } = transcript;
  const written = writePlanned(db, id, (stored) => {
    const existingRow = stored?.row;
    const existing = existingRow ? assembleSessionMetadata(existingRow) : null;
    const { keys, changed } = transcriptActivity(transcript, stored);
    const activity = existingRow === undefined || changed;
    const data = buildPersistedSession({
      id,
      state,
      settings,
      workspaceRoot,
      existing,
      storedUserCount: existingRow?.messageCount ?? 0,
      messages,
      existingUpdatedAt: existingRow?.updatedAt,
      activity
    });
    return planPersist(data, transcript, stored, keys);
  });
  if (written) sessionTranscriptCache.invalidate(id);
}

/**
 * Read a session with in-memory redaction applied, no writes beyond the
 * one-time import of its JSON archive. Credential rewrite is `loadSession`'s
 * job — peek/browse must not touch the archive file.
 */
export function readSession(id: string): SessionData | null {
  if (!isValidSessionId(id)) return null;
  try {
    const db = ensureSessionDb();
    if (!resolveRow(db, id)) return null;
    const data = sessionTranscriptCache.readParsed(id, rowVersion(db, id), () => {
      const snapshot = readRowSnapshot(db, id);
      return snapshot ? assembleSessionData(snapshot.row, snapshot.messages) : null;
    });
    if (!data) return null;
    return redactSessionRecordForPersistence(data);
  } catch (error) {
    noteSuppressedError("session-store.readSession", error, "best-effort");
    return null;
  }
}

export function loadSession(id: string): SessionData | null {
  if (!isValidSessionId(id)) return null;
  try {
    const db = ensureSessionDb();
    if (!resolveRow(db, id)) return null;
    applyPendingSourceSanitize(db, id);
    const data = sessionTranscriptCache.readParsed(id, rowVersion(db, id), () => {
      const snapshot = readSnapshotOrLog(db, id);
      return snapshot ? assembleSessionData(snapshot.row, snapshot.messages) : null;
    });
    if (!data) return null;
    return redactSessionRecordForPersistence(data);
  } catch (error) {
    noteSuppressedError("session-store.loadSession", error, "best-effort");
    return null;
  }
}

/**
 * Read a safe, restored transcript for repeated paging of an inactive session.
 * The loader remains the caller's session-loading path (including migrations);
 * the row's revision lets subsequent page requests reuse its normalized
 * messages.
 */
export function loadRestoredSessionMessages(
  id: string,
  idPrefix: string,
  load: (sessionId: string) => SessionData | null
): StoreMessage[] | null {
  if (!isValidSessionId(id)) return null;
  const db = ensureSessionDb();
  if (!resolveRow(db, id)) return null;
  return sessionTranscriptCache.loadRestored(id, rowVersion(db, id), idPrefix, load);
}

/** Load one restored page straight from the message rows. */
export function loadRestoredSessionMessagePage(
  id: string,
  beforeOrder: number,
  limit: number,
  idPrefix: string
): { messages: StoreMessage[]; olderAvailable: boolean } | null {
  if (Number.isNaN(beforeOrder) || !Number.isFinite(limit) || limit < 1) return null;
  if (!isValidSessionId(id)) return null;
  const db = ensureSessionDb();
  if (!resolveRow(db, id)) return null;
  const page = selectMessagePage(db, id, beforeOrder, Math.min(160, Math.trunc(limit)));
  const messages: StoreMessage[] = [];
  for (const entry of page.messages) {
    try {
      const message = JSON.parse(entry.json) as SessionData["messages"][number];
      messages.push(restoreMessageAs(message, entry.restoreIndex, idPrefix));
    } catch (error) {
      noteSuppressedError("session-store.loadRestoredSessionMessagePage", error, "probe");
    }
  }
  return { messages, olderAvailable: page.olderAvailable };
}

/**
 * List sessions, optionally filtered to a specific workspace.
 * Returns rich metadata including title and message count.
 */
export function listSessions(workspaceRoot?: string): SessionMeta[] {
  return listStoredSessions(workspaceRoot);
}

/** A committed in-process edit of a stored chat's record (rename, filing, pins). */
export interface SessionRecordUpdate {
  id: string;
  /** The row's `updatedAt` this edit was applied over. */
  previousUpdatedAt: number;
  updatedAt: number;
}

const recordUpdateListeners = new Set<(update: SessionRecordUpdate) => void>();

/**
 * Lets a live chat tell its own record edits from a peer process's writes:
 * both advance `updatedAt`, only ours arrive here.
 */
export function onSessionRecordUpdated(
  listener: (update: SessionRecordUpdate) => void
): () => void {
  recordUpdateListeners.add(listener);
  return () => {
    recordUpdateListeners.delete(listener);
  };
}

function notifyRecordUpdated(update: SessionRecordUpdate): void {
  for (const listener of recordUpdateListeners) {
    try {
      listener(update);
    } catch (error) {
      noteSuppressedError("session-store.recordUpdated", error, "best-effort");
    }
  }
}

/**
 * Read-modify-write one persisted session; `mutate` returns false to skip the
 * write. `mutate` runs on a lock-free snapshot and runs again on a fresh one
 * when a peer wrote the chat in between — it must change nothing but `data`.
 */
export function updateSessionRecord(id: string, mutate: (data: SessionData) => boolean): boolean {
  if (!isValidSessionId(id)) return false;
  try {
    const db = ensureSessionDb();
    if (!resolveRow(db, id)) return false;
    let previousUpdatedAt = 0;
    const written = writePlanned(db, id, (stored) => {
      if (!stored) return null;
      previousUpdatedAt = stored.row.updatedAt;
      const data = assembleSessionData(stored.row, parseStoredMessages(stored.jsons()));
      return mutate(data) ? planPersist(data, prepareTranscript(data.messages), stored) : null;
    });
    if (written) {
      sessionTranscriptCache.invalidate(id);
      notifyRecordUpdated({
        id,
        previousUpdatedAt,
        updatedAt: getSessionRow(db, id)?.updatedAt ?? previousUpdatedAt
      });
    }
    return written;
  } catch (error) {
    // A busy database (SQLITE_BUSY after the wait budget) lands here too: the
    // rename / pin did not happen, and the log line is the only trace of why.
    noteSuppressedError("session-store.updateSessionRecord", error, "best-effort");
    return false;
  }
}

/** Rename a session by updating its title field on disk. */
export function renameSession(id: string, title: string): boolean {
  const next = truncate(title.trim(), 80, "");
  if (!next) return false;
  return updateSessionRecord(id, (data) => {
    data.title = next;
    // Deliberate: renaming counts as activity so the chat rises in the sidebar
    // (see "bumps updatedAt on rename" in session-persistence.test.ts).
    data.updatedAt = Date.now();
    return true;
  });
}

/** Archive / pin (filing only, never recency). True when the chat exists in that state. */
export function fileSession(id: string, change: { archived?: boolean; pinned?: boolean }): boolean {
  let found = false;
  let changed = false;
  const written = updateSessionRecord(id, (data) => {
    found = true;
    changed = applySessionFiling(data, change);
    return changed;
  });
  // A needed write that did not land (busy database, parse error) is not "in that state".
  return found && (written || !changed);
}

/** The stored `updatedAt` of `id`, read from its row alone (no transcript); null when no row exists. */
export function sessionStoredUpdatedAt(id: string): number | null {
  if (!isValidSessionId(id)) return null;
  return getSessionRow(ensureSessionDb(), id)?.updatedAt ?? null;
}

/** True when a row exists for `id` — the peer-delete signal for live scopes. */
export function sessionStoredExists(id: string): boolean {
  if (!isValidSessionId(id)) return false;
  return sessionRowExists(ensureSessionDb(), id);
}
