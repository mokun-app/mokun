/**
 * One-time return of the legacy unscoped memory bucket to the workspaces that
 * wrote it: each record moves to the workspace its session ran in
 * (`MemoryService.rescopeLegacyMemories`). Records whose session no longer
 * exists stay in the bucket, which a workspace reads only through an explicit
 * memory link. Journaled like the other startup migrations — it runs once, and
 * a failed pass is retried on the next boot.
 */
import { existsSync } from "node:fs";
import path from "node:path";

import { MemoryService, listSessions, noteSuppressedError } from "@mokun/runtime";

import { hashWorkspace } from "./lockfile.js";
import {
  markMigrationCompleted,
  readMigrationJournal,
  writeMigrationJournal
} from "./migrations-journal.js";

export const MEMORY_SCOPE_MIGRATION_ID = "memory-scope-per-workspace-v1";

/**
 * Session id → memory workspace hash, from the stored sessions' workspace
 * roots; the session list is read on the first lookup, so an empty bucket never opens it.
 */
function storedSessionWorkspaces(): (sessionId: string) => string | undefined {
  let byId: Map<string, string> | undefined;
  return (sessionId) => {
    if (!byId) {
      byId = new Map();
      for (const session of listSessions()) {
        if (session.workspaceRoot) byId.set(session.id, hashWorkspace(session.workspaceRoot));
      }
    }
    return byId.get(sessionId);
  };
}

/** Runs against `<configDir>/memories.db` before the app opens it; a missing database has nothing to move. */
export function runMemoryScopeMigration(opts: {
  configDir: string;
  /** Test seam: replaces the lookup in the stored sessions. */
  workspaceOfSession?: (sessionId: string) => string | undefined;
}): { moved: number; remaining: number } | null {
  const journal = readMigrationJournal(opts.configDir);
  if (journal.completed.includes(MEMORY_SCOPE_MIGRATION_ID)) return null;
  const dbPath = path.join(opts.configDir, "memories.db");
  if (!existsSync(dbPath)) return null;
  let service: MemoryService | undefined;
  try {
    service = new MemoryService({ dbPath });
    const result = service.rescopeLegacyMemories(
      opts.workspaceOfSession ?? storedSessionWorkspaces()
    );
    writeMigrationJournal(
      opts.configDir,
      markMigrationCompleted(journal, MEMORY_SCOPE_MIGRATION_ID)
    );
    if (result.moved > 0 || result.remaining > 0) {
      console.error(
        `[migrations] memory scope: ${result.moved} record(s) returned to their workspace, ${result.remaining} unassigned`
      );
    }
    return result;
  } catch (error) {
    noteSuppressedError("memory-scope-migration.run", error, "best-effort");
    return null;
  } finally {
    service?.close();
  }
}
