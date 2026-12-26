/**
 * The journal of a restore: what it overwrites, where the original is kept, and
 * how to put everything back after a crash, an error or an undo.
 */
import path from "node:path";
import { lstat, rename, copyFile, rm, readFile, writeFile } from "node:fs/promises";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";
import { replaceSqliteContents } from "../utils/sqlite-file.js";
import { sessionDbPathFor } from "../sessions/session-db.js";
import { MEMORY_DB_BACKUP_PATH } from "./backup-include.js";

export interface RestoreJournal {
  state: "applying" | "done";
  /**
   * `undo` names the original kept under `files/`; null when there was none.
   * A `database` original is a snapshot, put back through SQLite's locking.
   */
  files: Array<{ dest: string; undo: string | null; database?: boolean }>;
  sessionsSnapshot: boolean;
  sessionsTouched: boolean;
  memory: { existed: boolean; aside: string | null } | null;
}

const JOURNAL_NAME = "journal.json";
export const UNDO_SESSIONS_SNAPSHOT = "sessions.db";

export function undoDirFor(configDir: string): string {
  return `${configDir}.restore-undo`;
}

export async function exists(filePath: string): Promise<boolean> {
  try {
    await lstat(filePath);
    return true;
  } catch (error) {
    noteSuppressedError("backup-restore-journal.exists", error, "probe");
    return false;
  }
}

export async function moveFile(from: string, to: string): Promise<void> {
  try {
    await rename(from, to);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error;
    const partial = `${to}.restore-partial`;
    await copyFile(from, partial);
    await rename(partial, to);
    await rm(from, { force: true });
  }
}

async function readJournal(undoDir: string): Promise<RestoreJournal | null> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(path.join(undoDir, JOURNAL_NAME), "utf8"));
  } catch (error) {
    noteSuppressedError("backup-restore-journal.readJournal", error, "probe");
    return null;
  }
  return journalFromJson(raw);
}

/** A journal read back from disk; entries it cannot read are dropped so the rest still undoes. */
export function journalFromJson(raw: unknown): RestoreJournal | null {
  if (!isRecord(raw) || !Array.isArray(raw.files)) return null;
  const memory = isRecord(raw.memory) ? raw.memory : null;
  return {
    state: raw.state === "done" ? "done" : "applying",
    files: raw.files.flatMap((entry: unknown) =>
      isRecord(entry) && typeof entry.dest === "string"
        ? [
            {
              dest: entry.dest,
              undo: typeof entry.undo === "string" ? entry.undo : null,
              ...(entry.database === true ? { database: true } : {})
            }
          ]
        : []
    ),
    sessionsSnapshot: raw.sessionsSnapshot === true,
    sessionsTouched: raw.sessionsTouched === true,
    memory: memory
      ? {
          existed: memory.existed === true,
          aside: typeof memory.aside === "string" ? memory.aside : null
        }
      : null
  };
}

export async function writeJournal(undoDir: string, journal: RestoreJournal): Promise<void> {
  const file = path.join(undoDir, JOURNAL_NAME);
  await writeFile(`${file}.partial`, JSON.stringify(journal), "utf8");
  await rename(`${file}.partial`, file);
}

/** Put everything the journal lists back, then drop the undo folder. */
export async function rollbackFromJournal(
  configDir: string,
  journal: RestoreJournal
): Promise<void> {
  const undoDir = undoDirFor(configDir);
  for (const entry of [...journal.files].reverse()) {
    if (entry.undo === null) {
      await rm(entry.dest, { force: true });
      continue;
    }
    const kept = path.join(undoDir, "files", entry.undo);
    // A missing copy means the original never left its place.
    if (!(await exists(kept))) continue;
    if (entry.database) {
      await replaceSqliteContents(kept, entry.dest);
      continue;
    }
    await rm(entry.dest, { recursive: true, force: true });
    await moveFile(kept, entry.dest);
  }
  if (journal.sessionsTouched && journal.sessionsSnapshot) {
    const live = sessionDbPathFor(path.join(configDir, "sessions"));
    await replaceSqliteContents(path.join(undoDir, UNDO_SESSIONS_SNAPSHOT), live);
  }
  if (journal.memory) {
    const live = path.join(configDir, MEMORY_DB_BACKUP_PATH);
    const aside = journal.memory.aside ? path.join(configDir, journal.memory.aside) : null;
    if (!journal.memory.existed) {
      for (const suffix of ["", "-wal", "-shm"]) await rm(`${live}${suffix}`, { force: true });
    } else if (aside && (await exists(aside))) {
      await replaceSqliteContents(aside, live);
    }
  }
  await rm(undoDir, { recursive: true, force: true });
}

/** Undo a restore a crash cut short; true when there was one. */
export async function recoverInterruptedRestore(configDir: string): Promise<boolean> {
  const journal = await readJournal(undoDirFor(configDir));
  if (journal?.state !== "applying") return false;
  await rollbackFromJournal(configDir, journal);
  return true;
}

/** Put the data back as it was before the last completed restore. */
export async function undoMokunRestore(configDir: string): Promise<void> {
  const journal = await readJournal(undoDirFor(configDir));
  if (!journal) throw new Error("There is no restore to undo.");
  await rollbackFromJournal(configDir, journal);
}
