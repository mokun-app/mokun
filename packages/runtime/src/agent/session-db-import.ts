/**
 * JSON → database import. The per-session JSON files are the import source
 * (historical writes, backups restored over the directory, peers from older
 * builds) and the export format — never a second live copy.
 *
 * Feeding is stat-driven: a file whose (mtime, size) is already in
 * `session_imports` costs one stat, everything else is parsed once. The
 * database wins on id conflicts — after the first import the JSON archive
 * only ever adds sessions, it never overrides a row (a backup restore in
 * replace mode asks for that explicitly).
 */
import type { StoreMessage } from "./agent-store-types.js";
import path from "node:path";
import { existsSync, readdirSync, statSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { isValidSessionId } from "../chat/session-id.js";
import { redactSessionTranscript } from "../replay/redaction.js";
import { redactSessionRecordForPersistence } from "../utils/settings-redaction.js";
import { migrateTurnPresentations } from "./presentation/turn-presentation-migrate.js";
import {
  getSessionSearchDirs,
  readSessionData,
  sessionTranscriptCache
} from "./session-file-io.js";
import { isReadOnlyHandle } from "../utils/sqlite-file.js";
import { isRecord } from "../utils/unknown-record.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import {
  isBusyError,
  getImportedFile,
  getImportedDirMtime,
  sessionImportsMap,
  recordImportedDir,
  upsertMessages,
  deleteAllMessages,
  recordImportedFile,
  getSessionRow,
  upsertSessionRow,
  withSessionTx,
  type ImportedFileState
} from "./session-db.js";
import { sharedChatWorkspaceRoot } from "./session-workspace-scope.js";
import { messageRowsFor, splitSessionRecord, toSessionRow } from "./session-db-record.js";
import { restoreIndexByPosition } from "./session-restore.js";
import type { SessionData } from "./session-store.js";

/**
 * Resolution of a filesystem timestamp, read off the stamp itself: FAT keeps
 * even seconds, HFS+ and ext3 whole seconds, anything else counts as exact.
 */
function stampResolutionMs(mtimeMs: number): number {
  if (mtimeMs % 2000 === 0) return 2000;
  return mtimeMs % 1000 === 0 ? 1000 : 1;
}

/**
 * A directory scanned within one timestamp tick of its mtime can still gain a
 * file that gets the same mtime, so that scan is not recorded as complete and
 * the directory is looked at again.
 */
function mtimeIsTrustworthy(mtimeMs: number, scannedAt: number): boolean {
  return scannedAt - mtimeMs >= stampResolutionMs(mtimeMs);
}

/** The clock and directory stat of a feed — injectable so the racy-mtime rule needs no sleeps. */
export interface FeedClock {
  now(): number;
  statDir(dir: string): { mtimeMs: number };
}

const systemFeedClock: FeedClock = { now: () => Date.now(), statDir: (dir) => statSync(dir) };

/** Import JSON sessions the database has not seen (or saw in another shape). */
export function feedJsonSessions(db: DatabaseSync, clock: FeedClock = systemFeedClock): number {
  // A database from a newer Mokun is read, never written: nothing is imported into it.
  if (isReadOnlyHandle(db)) return 0;
  let imported = 0;
  let imports: Map<string, ImportedFileState> | undefined;
  for (const dir of getSessionSearchDirs()) {
    if (!existsSync(dir)) continue;
    let dirMtimeMs: number;
    let scannedAt: number;
    try {
      scannedAt = clock.now();
      dirMtimeMs = clock.statDir(dir).mtimeMs;
    } catch (error) {
      noteSuppressedError("session-db-import.feedJsonSessions.statDir", error, "probe");
      continue;
    }
    if (getImportedDirMtime(db, dir) === dirMtimeMs) continue;
    imports ??= sessionImportsMap(db);
    const result = feedDir(db, dir, imports);
    imported += result.imported;
    // Record the pre-scan mtime: a file added during the scan leaves the
    // directory newer than this, so the next call rescans. A file left for a
    // retry keeps the directory open.
    if (result.complete && mtimeIsTrustworthy(dirMtimeMs, scannedAt)) {
      recordImportedDir(db, dir, dirMtimeMs);
    }
  }
  return imported;
}

/** Import the new or changed `*.json` files of one directory; `complete` is false when a file must be retried. */
function feedDir(
  db: DatabaseSync,
  dir: string,
  imports: Map<string, ImportedFileState>
): { imported: number; complete: boolean } {
  let files: string[];
  try {
    files = readdirSync(dir);
  } catch (error) {
    noteSuppressedError("session-db-import.feedDir.readdir", error, "probe");
    return { imported: 0, complete: false };
  }
  let imported = 0;
  let complete = true;
  for (const file of files) {
    if (!file.endsWith(".json")) continue;
    const filePath = path.join(dir, file);
    let stats: { mtimeMs: number; size: number };
    try {
      stats = statSync(filePath);
    } catch (error) {
      noteSuppressedError("session-db-import.feedDir.stat", error, "probe"); // deleted between readdir and stat
      continue;
    }
    const known = imports.get(filePath);
    if (known && known.mtimeMs === stats.mtimeMs && known.size === stats.size) continue;
    try {
      if (importSessionFile(db, filePath, { stats, quarantine: false })) imported += 1;
    } catch (error) {
      // A busy database: this file is retried, the rest of the list still loads.
      noteSuppressedError("session-db-import.feedJsonSessions", error, "best-effort");
      complete = false;
    }
  }
  return { imported, complete };
}

export interface ImportFileOptions {
  /** The file's stat when the caller already has it. */
  stats?: { mtimeMs: number; size: number };
  /**
   * Default true. False is the list-feed path: a sidebar listing must never
   * mutate the directory (a corrupt file has to reach the delete protocol
   * untouched — see `refocusAfterRemoval`).
   */
  quarantine?: boolean;
  /** The file's content replaces an existing row of the same id (a backup restore). */
  replace?: boolean;
}

/**
 * Import one JSON file (an id conflict keeps the database row unless
 * `replace`) and mark the file's shape as consumed. Returns true when a row
 * was created or replaced.
 */
export function importSessionFile(
  db: DatabaseSync,
  filePath: string,
  options: ImportFileOptions = {}
): boolean {
  let stamp = options.stats;
  if (!stamp) {
    try {
      stamp = statSync(filePath);
    } catch (error) {
      noteSuppressedError("session-db-import.importSessionFile.stat", error, "probe");
      return false;
    }
  }
  const consumed = (needsSanitize: boolean): false => {
    recordImportedFile(db, filePath, {
      mtimeMs: stamp.mtimeMs,
      size: stamp.size,
      needsSanitize
    });
    return false;
  };
  try {
    return importParsed(db, filePath, options, consumed);
  } catch (error) {
    if (isBusyError(error)) throw error;
    // One unreadable legacy file must never take the listing down with it:
    // consume its (mtime, size) and move on; a changed file is tried again.
    noteSuppressedError("session-db-import.importSessionFile", error, "best-effort");
    return consumed(false);
  }
}

function importParsed(
  db: DatabaseSync,
  filePath: string,
  options: ImportFileOptions,
  consumed: (needsSanitize: boolean) => false
): boolean {
  const { quarantine = true, replace = false } = options;
  const data = readSessionData(filePath, { quarantine });
  if (!data) return consumed(false);
  const fileStem = path.basename(filePath, ".json");
  const id = isValidSessionId(data.id) ? data.id : fileStem;
  if (!isValidSessionId(id)) return consumed(false);
  if (!replace && getSessionRow(db, id)) return consumed(false);

  const safe = redactSessionRecordForPersistence(data);
  const needsSanitize =
    JSON.stringify(safe.settings ?? null) !== JSON.stringify(data.settings ?? null);
  // Same persisted form a save writes: transcript redacted, presentation
  // backfilled — so paged reads and later saves agree with the archive.
  const redacted = redactSessionTranscript(safe.messages.filter(isRecord));
  // Archived rows are StoreMessage-shaped; the migration tolerates older rows that lack optional fields.
  const messages = migrateTurnPresentations(redacted as StoreMessage[]).messages;
  // An archive file from a build that kept no root belongs to the shared chat space.
  const rooted = safe.workspaceRoot?.trim()
    ? {}
    : {
        workspaceRoot: sharedChatWorkspaceRoot(),
        projectName: path.basename(sharedChatWorkspaceRoot())
      };
  const imported: SessionData = { ...safe, ...rooted, id, messages };
  const messageJsons = messages.map((message) => JSON.stringify(message));
  const split = splitSessionRecord(imported, messageJsons);
  const restoreIndexes = restoreIndexByPosition(messages);
  // The database wins an id conflict unless the caller replaces it, and a
  // peer process may have created or saved this chat since the check above:
  // decide under the write lock.
  const created = withSessionTx(db, () => {
    const local = getSessionRow(db, id);
    if (local && !replace) return false;
    // SQL bumps `rev` of a replaced row, so every process's transcript cache drops it.
    if (local) deleteAllMessages(db, id);
    upsertSessionRow(db, toSessionRow(id, split, 1));
    upsertMessages(db, id, messageRowsFor(messages, messageJsons, 0, restoreIndexes));
    consumed(needsSanitize);
    return true;
  });
  if (!created) return consumed(false);
  sessionTranscriptCache.invalidate(id);
  return true;
}

/**
 * Load-time credential scrub for an imported archive file: `loadSession`
 * applies it once (the row is already redacted; the source file catches up),
 * exactly like the JSON-era rewrite — `readSession` never triggers it.
 */
export function takePendingSourceSanitize(db: DatabaseSync, filePath: string): boolean {
  const known = getImportedFile(db, filePath);
  if (!known?.needsSanitize) return false;
  recordImportedFile(db, filePath, { ...known, needsSanitize: false });
  return true;
}
