/**
 * Startup-migration journal: which migrations completed, the in-flight plan of
 * a started one, and pre-image backups of the files a migration rewrites.
 *
 * Crash-safety contract (`migrations.ts`):
 * - a completed migration is recorded here and never re-runs (no per-boot scan);
 * - a sweep's plan (the ids or files it will touch) is persisted here BEFORE
 *   anything is written, so a crash between phases can never lose it — the next
 *   boot replays the journal and converges;
 * - every write is atomic (tmp + rename); the pre-image of what a sweep
 *   changes is kept once under `migration-backups/<id>/` (never overwritten on retry).
 */

import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync } from "node:fs";
import path from "node:path";
import { asRecord, unknownErrorMessage, writeFileAtomic } from "@mokun/runtime";

const JOURNAL_FILE = "startup-migrations.json";
const JOURNAL_SCHEMA_VERSION = 1;

export interface PendingMigration {
  /** The planned targets (session ids, file paths) of a sweep, journaled before it writes. */
  items: string[];
}

export interface MigrationJournal {
  completed: string[];
  pending: Record<string, PendingMigration>;
  /** Inputs a completed migration left untouched (unreadable or not importable), by migration id. */
  skipped?: Record<string, string[]>;
}

function migrationJournalPath(configDir: string): string {
  return path.join(configDir, JOURNAL_FILE);
}

/** Missing or unreadable journal = nothing completed (migrations are idempotent). */
export function readMigrationJournal(configDir: string): MigrationJournal {
  const empty: MigrationJournal = { completed: [], pending: {} };
  const file = migrationJournalPath(configDir);
  if (!existsSync(file)) return empty;
  try {
    const parsed = asRecord(JSON.parse(readFileSync(file, "utf8")));
    if (!parsed || parsed.schemaVersion !== JOURNAL_SCHEMA_VERSION) return empty;
    const completed = Array.isArray(parsed.completed)
      ? parsed.completed.filter((id): id is string => typeof id === "string")
      : [];
    const pending: Record<string, PendingMigration> = {};
    for (const [id, value] of Object.entries(asRecord(parsed.pending) ?? {})) {
      const entry = asRecord(value);
      if (entry) {
        const items = Array.isArray(entry.items)
          ? entry.items.filter((item): item is string => typeof item === "string")
          : [];
        pending[id] = { items };
      }
    }
    const skipped: Record<string, string[]> = {};
    for (const [id, value] of Object.entries(asRecord(parsed.skipped) ?? {})) {
      if (Array.isArray(value)) skipped[id] = value.filter((item) => typeof item === "string");
    }
    return { completed, pending, ...(Object.keys(skipped).length > 0 ? { skipped } : {}) };
  } catch (error) {
    console.error(
      `[migrations] unreadable journal, re-running idempotent migrations: ${unknownErrorMessage(error)}`
    );
    return empty;
  }
}

export function writeMigrationJournal(configDir: string, journal: MigrationJournal): void {
  writeFileAtomic(
    migrationJournalPath(configDir),
    JSON.stringify({ schemaVersion: JOURNAL_SCHEMA_VERSION, ...journal }, null, 2)
  );
}

export function markMigrationCompleted(
  journal: MigrationJournal,
  id: string,
  skipped: readonly string[] = []
): MigrationJournal {
  const pending = { ...journal.pending };
  delete pending[id];
  const noted = skipped.length > 0 ? { ...journal.skipped, [id]: [...skipped] } : journal.skipped;
  return {
    completed: journal.completed.includes(id) ? journal.completed : [...journal.completed, id],
    pending,
    ...(noted ? { skipped: noted } : {})
  };
}

/** Keep a file's bytes once, owner-only, under the migration's backup folder (never overwritten on retry). */
export function backupFileOnce(
  configDir: string,
  migrationId: string,
  name: string,
  source: string
): void {
  const dir = path.join(configDir, "migration-backups", migrationId);
  const target = path.join(dir, name);
  if (existsSync(target)) return;
  mkdirSync(path.dirname(target), { recursive: true });
  // Copy beside the target and rename, so a crash never leaves a partial pre-image that retries trust.
  const partial = `${target}.partial`;
  copyFileSync(source, partial);
  chmodSync(partial, 0o600);
  renameSync(partial, target);
}

export interface StartupMigrationOptions {
  configDir: string;
  /** Workspace roots of the stored sessions; given, the sweep over known folders runs too. */
  sessionRoots?: readonly string[];
  /** Test seam: runs after the plan is journaled and before anything changes (simulate a crash). */
  beforeApply?: (migrationId: string) => void;
}

/**
 * Journal the plan, run `apply`, then record completion; a throw keeps the
 * plan pending. `apply` may return the inputs it left untouched, which the
 * journal keeps beside the completion.
 */
export function runJournaled(
  opts: StartupMigrationOptions,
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
