/**
 * Startup migrations for chat project storage format changes.
 *
 * Migration 1 – workspace hash case normalization:
 *   The `hashWorkspace` function now calls `realpathSync` so macOS case differences
 *   (e.g. `mokun` vs `Mokun` in Application Support) no longer produce different
 *   hashes. This migration rewrites memory records that used the old raw-string hash
 *   to use the new canonical hash.
 *
 * Memory-hash sweep `memory-hash-canonical-v2`: the same rewrite over every
 *   known root (chat projects and their read-only paths, plus the workspace root
 *   of every stored session). The plan (old → new hash, rows moved) is journaled
 *   and the (id, hash) pairs it changes are kept under `migration-backups/`
 *   before the one transaction that rewrites them.
 *
 * Migration 2 – credentials in session files (`runSessionCredentialScrub`):
 *   Older builds persisted provider credentials into saved sessions. Saves and
 *   loads redact them now, so only those old files carry any. Each sessions
 *   directory is scrubbed once; the scan parses every transcript, which as a
 *   per-boot pass cost hundreds of milliseconds on every start.
 *
 * The session-store sweeps (rootless sessions, page-store sidecars) live in
 * `migrations-session-sweeps.ts`.
 *
 * All run until they complete once, then never again (`migrations-journal.ts`:
 * completion marker, plan written before any change, pre-image backups).
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";

import {
  listSessions,
  memoryRowsOfHash,
  noteSuppressedError,
  sanitizeSavedSessions
} from "@mokun/runtime";

import { canonicalizePath, hashWorkspace, legacyHashWorkspace } from "./lockfile.js";
import { runMemoryScopeMigration } from "./memory-scope-migration.js";
import { runMcpOAuthRenameSweep } from "./migrations-mcp-oauth.js";
import {
  backupJsonOnce,
  markMigrationCompleted,
  readMigrationJournal,
  writeMigrationJournal
} from "./migrations-journal.js";
import { runProviderFlatFieldsSweep } from "./migrations-provider-fields.js";
import {
  runSessionArchiveImport,
  runSessionStoreSweeps,
  type SessionSweepOptions
} from "./migrations-session-sweeps.js";

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

interface ChatProject {
  id: string;
  name: string;
  rootPath: string;
  readOnlyPaths?: Array<{ path?: string; enabled?: boolean }>;
}

function readProjectIndex(configDir: string): ChatProject[] {
  try {
    const indexPath = path.join(configDir, "Chat Projects", "index.json");
    const data = JSON.parse(readFileSync(indexPath, "utf-8")) as { projects?: ChatProject[] };
    return data.projects ?? [];
  } catch (error) {
    noteSuppressedError("migrations.readProjectIndex", error, "probe");
    return [];
  }
}

// ---------------------------------------------------------------------------
// Migration 1 – memory hash case normalization
// ---------------------------------------------------------------------------

/** Chat project roots and their enabled read-only paths. */
function projectIndexRoots(configDir: string): string[] {
  return readProjectIndex(configDir).flatMap((project) => [
    project.rootPath,
    ...(project.readOnlyPaths ?? [])
      .filter((r) => r.path && r.enabled !== false)
      .map((r) => r.path!)
  ]);
}

/** Returns the old → new hash moves for every root whose hash changed. */
function planMemoryHashNormalization(roots: Iterable<string>): Array<[string, string]> {
  const moves = new Map<string, string>();
  for (const root of roots) {
    const oldHash = legacyHashWorkspace(root);
    const newHash = hashWorkspace(root); // uses canonicalizePath internally
    if (oldHash !== newHash && !moves.has(oldHash)) moves.set(oldHash, newHash);
  }
  return [...moves];
}

interface MemoryHashRow {
  id: string;
  workspaceHash: string;
}

interface HashMoveHooks {
  /** Runs inside the write transaction, before the first change: the moves with row counts and the pre-image. */
  beforeWrite?: (plan: string[], preImage: MemoryHashRow[]) => void;
}

/** Apply hash moves in one transaction — all or nothing, idempotent on replay. */
function applyHashMoves(
  dbPath: string,
  moves: ReadonlyArray<[string, string]>,
  hooks: HashMoveHooks = {}
): void {
  if (moves.length === 0 || !existsSync(dbPath)) return;
  const db = new DatabaseSync(dbPath);
  try {
    const hasMemories = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'memories'")
      .get();
    if (!hasMemories) return;
    db.exec("BEGIN IMMEDIATE");
    try {
      const rows = moves.map(([oldHash]) => memoryRowsOfHash(db, oldHash));
      const plan = moves.flatMap(([oldHash, newHash], i) =>
        rows[i]!.length > 0 ? [`${oldHash} -> ${newHash}: ${rows[i]!.length}`] : []
      );
      if (plan.length > 0) hooks.beforeWrite?.(plan, rows.flat());
      const update = db.prepare("UPDATE memories SET workspace_hash = ? WHERE workspace_hash = ?");
      for (const [oldHash, newHash] of moves) update.run(newHash, oldHash);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  } finally {
    db.close();
  }
}

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

export const MEMORY_HASH_MIGRATION_ID = "memory-hash-canonical-v1";
export const MEMORY_HASH_V2_MIGRATION_ID = "memory-hash-canonical-v2";
export type StartupMigrationOptions = SessionSweepOptions;

/**
 * Run the startup migrations that have not completed yet (`migrations-journal.ts`).
 * Each phase is safe to interrupt: the next boot replays the journal and converges.
 * The memory-scope pass reads the stored session roots, so the sweep that gives
 * rootless sessions the shared chat space runs after it.
 */
export function runStartupMigrations(opts: StartupMigrationOptions): void {
  runSessionArchiveImport(opts);
  runMemoryHashMigration(opts.configDir);
  runMemoryHashV2Migration(opts);
  runMemoryScopeMigration({ configDir: opts.configDir });
  runSessionStoreSweeps(opts);
  runMcpOAuthRenameSweep(opts);
  runProviderFlatFieldsSweep(opts);
}

/** Workspace root of every stored session, once each. */
function storedSessionRoots(): string[] {
  return [...new Set(listSessions().flatMap((s) => (s.workspaceRoot ? [s.workspaceRoot] : [])))];
}

function runMemoryHashV2Migration(opts: StartupMigrationOptions): void {
  const { configDir } = opts;
  const journal = readMigrationJournal(configDir);
  if (journal.completed.includes(MEMORY_HASH_V2_MIGRATION_ID)) return;
  try {
    const moves = planMemoryHashNormalization([
      ...projectIndexRoots(configDir),
      ...storedSessionRoots()
    ]);
    applyHashMoves(path.join(configDir, "memories.db"), moves, {
      beforeWrite: (plan, preImage) => {
        const pending = { ...journal.pending, [MEMORY_HASH_V2_MIGRATION_ID]: { items: plan } };
        writeMigrationJournal(configDir, { ...journal, pending });
        opts.beforeApply?.(MEMORY_HASH_V2_MIGRATION_ID);
        const digest = createHash("sha256").update(JSON.stringify(preImage)).digest("hex");
        backupJsonOnce(
          configDir,
          MEMORY_HASH_V2_MIGRATION_ID,
          `memory-hashes-${digest.slice(0, 12)}.json`,
          preImage
        );
      }
    });
    writeMigrationJournal(configDir, markMigrationCompleted(journal, MEMORY_HASH_V2_MIGRATION_ID));
  } catch (e) {
    console.error("[migrations] Memory hash sweep failed (retried next boot):", e);
  }
}

function runMemoryHashMigration(configDir: string): void {
  const journal = readMigrationJournal(configDir);
  if (journal.completed.includes(MEMORY_HASH_MIGRATION_ID)) return;
  try {
    applyHashMoves(
      path.join(configDir, "memories.db"),
      planMemoryHashNormalization(projectIndexRoots(configDir))
    );
    writeMigrationJournal(configDir, markMigrationCompleted(journal, MEMORY_HASH_MIGRATION_ID));
  } catch (e) {
    console.error("[migrations] Memory hash normalization failed (retried next boot):", e);
  }
}

export const SESSION_CREDENTIAL_SCRUB_MIGRATION_ID = "session-credential-scrub-v1";

/** Journal id of the scrub for one directory: a sessions path configured later gets its own pass. */
export function sessionCredentialScrubId(sessionsDir: string): string {
  return `${SESSION_CREDENTIAL_SCRUB_MIGRATION_ID}:${canonicalizePath(sessionsDir)}`;
}

/**
 * Migration 2: scrub persisted credentials once per existing sessions directory.
 * A directory that does not exist yet stays open (only current builds will
 * write into it, but a copied-in folder of old files still gets its pass).
 * Returns how many files were rewritten.
 */
export function runSessionCredentialScrub(opts: {
  configDir: string;
  sessionsDirs: string[];
}): number {
  let journal = readMigrationJournal(opts.configDir);
  const pending = [...new Set(opts.sessionsDirs.map(canonicalizePath))].filter(
    (dir) => existsSync(dir) && !journal.completed.includes(sessionCredentialScrubId(dir))
  );
  let sanitized = 0;
  for (const dir of pending) {
    try {
      sanitized += sanitizeSavedSessions([dir]).sanitized;
      journal = markMigrationCompleted(journal, sessionCredentialScrubId(dir));
      writeMigrationJournal(opts.configDir, journal);
    } catch (e) {
      console.error(
        `[migrations] Session credential scrub of ${dir} failed (retried next boot):`,
        e
      );
    }
  }
  return sanitized;
}
