/**
 * Recently deleted project files. Deleting a library entry MOVES it into
 * `<project>/.mokun/deleted/<id>/entry` beside a small record of where it
 * was and who kept it, so the project can give it back without the keeping
 * chat's checkpoints. The store sits outside every grant (a chat's grants are
 * its own folder, the library and the documents), is not part of the library
 * listing or the knowledge index, goes with the project folder and is not
 * copied by a project duplicate. An entry older than the retention is dropped
 * lazily, whenever the store is listed or something is added to it.
 */

import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { writeFileAtomic } from "../utils/atomic-write.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";
import { openHarnessOwnedDirSync } from "../tools/workspace-write/harness-fs.js";
import { normalizeKeptMove, type KeptMove } from "./chat-kept.js";
import { parseLibraryOrigin, type LibraryOrigin } from "./library-origin.js";

/** Where the store sits, relative to the project. */
export const DELETED_FILES_DIR = ".mokun/deleted";
const ENTRY_DIR = "entry";
const RECORD_FILE = "record.json";

/**
 * How long a deleted entry stays recoverable: a month is long enough to
 * notice a mistake after a holiday, and the store holds only what the user
 * deleted, so it stays small. Not tuned.
 * @provenance design
 */
export const DELETED_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

/** What the record keeps of a deleted entry. */
export interface DeletedFileRecord {
  id: string;
  /** `library/<name>`: where it sat. */
  ref: string;
  name: string;
  /** ISO time of the delete. */
  deletedAt: string;
  origin?: LibraryOrigin;
  /** The chat that kept it (a kept file). */
  keptBy?: string;
  /** That chat's redirect rows for the entry, put back on restore. */
  keptMoves?: KeptMove[];
}

/** The facts a delete records beside the entry. */
export interface DeletedFileFacts {
  origin?: LibraryOrigin | undefined;
  keptBy?: string | undefined;
  keptMoves?: readonly KeptMove[] | undefined;
}

export function deletedStoreRoot(projectRoot: string): string {
  return path.join(path.resolve(projectRoot), ...DELETED_FILES_DIR.split("/"));
}

/** The folder one deleted entry's record and files sit in. */
export function deletedEntryRoot(projectRoot: string, id: string): string | null {
  return /^[0-9a-f]{12}$/.test(id) ? path.join(deletedStoreRoot(projectRoot), id) : null;
}

/** The moved entry itself inside its deleted folder. */
export function deletedEntryFiles(projectRoot: string, id: string): string | null {
  const root = deletedEntryRoot(projectRoot, id);
  return root ? path.join(root, ENTRY_DIR) : null;
}

function parseRecord(id: string, raw: unknown): DeletedFileRecord | null {
  if (!isRecord(raw) || raw.id !== id) return null;
  const { ref, name, deletedAt } = raw;
  if (typeof ref !== "string" || !/^library\/(?!\.{1,2}$)[^/]+$/.test(ref)) return null;
  if (typeof name !== "string" || typeof deletedAt !== "string") return null;
  const keptMoves = Array.isArray(raw.keptMoves)
    ? raw.keptMoves.flatMap((row) => {
        const move = normalizeKeptMove(row);
        return move ? [move] : [];
      })
    : [];
  const origin = parseLibraryOrigin(raw.origin);
  return {
    id,
    ref,
    name,
    deletedAt,
    ...(origin ? { origin } : {}),
    ...(typeof raw.keptBy === "string" ? { keptBy: raw.keptBy } : {}),
    ...(keptMoves.length > 0 ? { keptMoves } : {})
  };
}

/** One record; null when it is unknown, unreadable or its files are gone (a rewind moved them back). */
export function readDeletedFile(projectRoot: string, id: string): DeletedFileRecord | null {
  const root = deletedEntryRoot(projectRoot, id);
  if (!root || !fs.existsSync(path.join(root, ENTRY_DIR))) return null;
  try {
    return parseRecord(id, JSON.parse(fs.readFileSync(path.join(root, RECORD_FILE), "utf8")));
  } catch (error) {
    noteSuppressedError("library-deleted.read", error, "probe");
    return null;
  }
}

/** Remove one deleted entry for good. */
export function purgeDeletedFile(projectRoot: string, id: string): boolean {
  const root = deletedEntryRoot(projectRoot, id);
  if (!root || !fs.existsSync(root)) return false;
  fs.rmSync(root, { recursive: true, force: true });
  return true;
}

function storedIds(projectRoot: string): string[] {
  try {
    return fs
      .readdirSync(deletedStoreRoot(projectRoot), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      noteSuppressedError("library-deleted.list", error, "probe");
    }
    return [];
  }
}

/**
 * Whether files without a readable record may still be recovered: the folder's
 * last change (the move into it) lies within the retention.
 */
function holdsRecentFiles(projectRoot: string, id: string, now: number): boolean {
  const root = deletedEntryRoot(projectRoot, id);
  if (!root || !fs.existsSync(path.join(root, ENTRY_DIR))) return false;
  try {
    return now - fs.statSync(root).mtimeMs <= DELETED_RETENTION_MS;
  } catch (error) {
    noteSuppressedError("library-deleted.age", error, "probe");
    return true;
  }
}

/**
 * Drop what is past the retention, and what has no files left (a rewind moved
 * the entry back, an interrupted delete). An unreadable record never costs
 * files before the retention is over. Returns the records kept.
 */
function sweep(projectRoot: string, now: number): DeletedFileRecord[] {
  const kept: DeletedFileRecord[] = [];
  for (const id of storedIds(projectRoot)) {
    const record = readDeletedFile(projectRoot, id);
    const at = record ? Date.parse(record.deletedAt) : Number.NaN;
    if (record && Number.isFinite(at) && now - at <= DELETED_RETENTION_MS) {
      kept.push(record);
      continue;
    }
    if (!record && holdsRecentFiles(projectRoot, id, now)) continue;
    try {
      purgeDeletedFile(projectRoot, id);
    } catch (error) {
      noteSuppressedError("library-deleted.sweep", error, "best-effort");
    }
  }
  return kept;
}

/** The project's recently deleted entries, newest first; expired ones are dropped first. */
export function listDeletedFiles(
  projectRoot: string,
  now: number = Date.now()
): DeletedFileRecord[] {
  return sweep(projectRoot, now).sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
}

/**
 * Move the library entry `entryDir` into the store through `move` (a
 * checkpointed move where one is available). The record is written first, so
 * an interrupted delete leaves a record without files, which the next sweep
 * removes; a move that fails leaves the entry where it was.
 */
export function stashLibraryEntry(input: {
  projectRoot: string;
  entryDir: string;
  name: string;
  facts: DeletedFileFacts;
  move: (from: string, to: string) => void;
  now?: number;
}): DeletedFileRecord {
  const now = input.now ?? Date.now();
  sweep(input.projectRoot, now);
  const id = randomBytes(6).toString("hex");
  const root = openHarnessOwnedDirSync(input.projectRoot, `${DELETED_FILES_DIR}/${id}`);
  const { origin, keptBy, keptMoves } = input.facts;
  const record: DeletedFileRecord = {
    id,
    ref: `library/${input.name}`,
    name: input.name,
    deletedAt: new Date(now).toISOString(),
    ...(origin ? { origin } : {}),
    ...(keptBy ? { keptBy } : {}),
    ...(keptMoves?.length ? { keptMoves: [...keptMoves] } : {})
  };
  writeFileAtomic(path.join(root, RECORD_FILE), JSON.stringify({ version: 1, ...record }, null, 2));
  try {
    input.move(input.entryDir, path.join(root, ENTRY_DIR));
  } catch (error) {
    fs.rmSync(root, { recursive: true, force: true });
    throw error;
  }
  return record;
}
