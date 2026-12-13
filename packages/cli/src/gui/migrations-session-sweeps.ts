/**
 * Boot sweeps over the session store, journaled like the other startup
 * migrations (`migrations-journal.ts`): the plan is written before any change,
 * a failed pass changes nothing it did not finish and is retried next boot.
 *
 * - rootless sessions: a stored chat without a workspace root is given the
 *   shared chat space (`<configDir>/Chat Workspace`) once; the pre-image of
 *   every changed row is kept under `migration-backups/`. Saves and imports
 *   stamp a root themselves (`resolvePersistedWorkspaceAttribution`,
 *   `importSessionFile`), so no new rootless session appears.
 * - JSON session archives (`sessions-json-import-v1`): every per-chat `*.json`
 *   file of the sessions directories is imported into the database once (the
 *   sidebar feed's importer); each file whose chat is verified in the database
 *   moves into `migration-backups/`, the rest stay and are listed in the journal.
 * - page-store sidecars: the per-session `*.pages.sqlite` files are derived
 *   data of a retired store; they are unlinked without a copy.
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, statSync, unlinkSync } from "node:fs";
import path from "node:path";

import {
  assignSessionRootIn,
  canonicalizeSessionWorkspace,
  importJsonSessionArchives,
  noteSuppressedError,
  rootlessSessionsIn
} from "@mokun/runtime";

import { chatWorkspaceDir } from "./chat-project-index.js";
import {
  backupFileOnce,
  backupJsonOnce,
  markMigrationCompleted,
  readMigrationJournal,
  writeMigrationJournal,
  type MigrationJournal
} from "./migrations-journal.js";

export const ROOTLESS_SESSIONS_MIGRATION_ID = "rootless-sessions-shared-space-v1";
export const PAGE_SIDECARS_MIGRATION_ID = "session-page-sidecars-v1";
export const SESSIONS_JSON_IMPORT_MIGRATION_ID = "sessions-json-import-v1";

export interface SessionSweepOptions {
  configDir: string;
  sessionsDirs: string[];
  /** Test seam: runs after the plan is journaled and before anything changes (simulate a crash). */
  beforeApply?: (migrationId: string) => void;
}

/**
 * Journal the plan, run `apply`, then record completion; a throw keeps the
 * plan pending. `apply` may return the inputs it left untouched, which the
 * journal keeps beside the completion.
 */
export function runJournaled(
  opts: Pick<SessionSweepOptions, "configDir" | "beforeApply">,
  id: string,
  plan: string[],
  apply: () => readonly string[] | void
): void {
  let journal: MigrationJournal = readMigrationJournal(opts.configDir);
  journal = { ...journal, pending: { ...journal.pending, [id]: { items: plan } } };
  writeMigrationJournal(opts.configDir, journal);
  opts.beforeApply?.(id);
  const skipped = apply() ?? [];
  writeMigrationJournal(opts.configDir, markMigrationCompleted(journal, id, skipped));
}

function sweepRootlessSessions(opts: SessionSweepOptions): void {
  const root = canonicalizeSessionWorkspace(chatWorkspaceDir(opts.configDir));
  const found = [...new Set(opts.sessionsDirs)].map((dir) => ({
    dir,
    sessions: rootlessSessionsIn(dir)
  }));
  const ids = [...new Set(found.flatMap(({ sessions }) => sessions.map((s) => s.id)))];
  runJournaled(opts, ROOTLESS_SESSIONS_MIGRATION_ID, ids, () => {
    for (const { dir, sessions } of found) {
      if (sessions.length === 0) continue;
      backupJsonOnce(
        opts.configDir,
        ROOTLESS_SESSIONS_MIGRATION_ID,
        `${path.basename(path.dirname(dir))}-${path.basename(dir)}.json`,
        sessions
      );
      assignSessionRootIn(
        dir,
        sessions.map((s) => s.id),
        root
      );
    }
  });
}

function archiveFilesIn(dir: string): string[] {
  if (!existsSync(dir)) return [];
  // An unreadable directory throws: the sweep stays pending and is retried.
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => path.join(dir, name));
}

/** Copy `file` into the migration's backup folder, then remove the original only when the copy is whole. */
function moveArchiveToBackup(configDir: string, dir: string, file: string): void {
  const label = createHash("sha256").update(dir).digest("hex").slice(0, 8);
  const name = path.join(label, path.basename(file));
  backupFileOnce(configDir, SESSIONS_JSON_IMPORT_MIGRATION_ID, name, file);
  const copy = path.join(configDir, "migration-backups", SESSIONS_JSON_IMPORT_MIGRATION_ID, name);
  if (statSync(copy).size !== statSync(file).size) throw new Error(`${name} differs from its copy`);
  unlinkSync(file);
}

/**
 * The first sessions directory owns the database. Files that cannot be
 * imported stay where they are; moves run before completion, so a crash
 * between them is retried.
 */
function sweepJsonSessionArchives(opts: SessionSweepOptions): void {
  const dirs = [...new Set(opts.sessionsDirs)];
  const found = dirs.map((dir) => ({ dir, files: archiveFilesIn(dir) }));
  const all = found.flatMap(({ files }) => files);
  const primary = dirs[0];
  if (!primary) return;
  runJournaled(opts, SESSIONS_JSON_IMPORT_MIGRATION_ID, all, () => {
    const { imported, unimported } = importJsonSessionArchives(primary, all);
    const done = new Set(imported);
    const kept = [...unimported];
    for (const { dir, files } of found) {
      for (const file of files.filter((f) => done.has(f))) {
        try {
          moveArchiveToBackup(opts.configDir, dir, file);
        } catch (error) {
          noteSuppressedError("migrations.sweepJsonSessionArchives", error, "best-effort");
          kept.push(file);
        }
      }
    }
    return kept;
  });
}

const PAGE_SIDECAR = /\.pages\.sqlite(-wal|-shm|-journal)?$/;

function sweepPageSidecars(opts: SessionSweepOptions): void {
  const files: string[] = [];
  for (const dir of new Set(opts.sessionsDirs)) {
    if (!existsSync(dir)) continue;
    // An unreadable directory throws: the sweep stays pending and is retried.
    for (const name of readdirSync(dir)) {
      if (PAGE_SIDECAR.test(name)) files.push(path.join(dir, name));
    }
  }
  runJournaled(opts, PAGE_SIDECARS_MIGRATION_ID, files, () => {
    const failed: string[] = [];
    for (const file of files) {
      try {
        unlinkSync(file);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
        noteSuppressedError("migrations.sweepPageSidecars", error, "best-effort");
        failed.push(file);
      }
    }
    if (failed.length > 0) throw new Error(`${failed.length} page-store sidecar(s) not removed`);
  });
}

/** Run the session-store sweeps that have not completed yet. */
export function runSessionStoreSweeps(opts: SessionSweepOptions): void {
  runSweeps(opts, [
    [ROOTLESS_SESSIONS_MIGRATION_ID, sweepRootlessSessions],
    [PAGE_SIDECARS_MIGRATION_ID, sweepPageSidecars]
  ]);
}

/** Import the JSON session archives; runs before everything that reads stored sessions' roots. */
export function runSessionArchiveImport(opts: SessionSweepOptions): void {
  runSweeps(opts, [[SESSIONS_JSON_IMPORT_MIGRATION_ID, sweepJsonSessionArchives]]);
}

function runSweeps(
  opts: SessionSweepOptions,
  sweeps: Array<[string, (o: SessionSweepOptions) => void]>
): void {
  for (const [id, sweep] of sweeps) {
    if (readMigrationJournal(opts.configDir).completed.includes(id)) continue;
    try {
      sweep(opts);
    } catch (error) {
      console.error(`[migrations] ${id} incomplete (retried next boot):`, error);
    }
  }
}
