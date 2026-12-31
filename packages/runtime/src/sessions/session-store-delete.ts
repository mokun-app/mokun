/**
 * Session deletion — the identity-last contract over every persisted copy:
 * JSON archive copies (current, legacy, configured), sidecars, and finally the
 * database row. Hooks confirm and clean first; a partial failure keeps enough
 * identity for an honest retry.
 */
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { readVersionedStoreOutcomeSync } from "../utils/storage-kit.js";
import {
  isValidSessionId,
  resolveSessionEventsPath,
  resolveSessionFilePath
} from "../workspace/session-id.js";
import { isValidSessionData } from "./session-data-shape.js";
import {
  canonicalizeSessionWorkspace,
  createSessionWorkspaceMatcher
} from "../tools/workspace-write/session-workspace-scope.js";
import {
  SESSION_SCHEMA_VERSION,
  getSessionsDir,
  sessionTranscriptCache
} from "./session-file-io.js";
import { deleteSessionRow, ensureSessionDb, getSessionRow, withSessionTx } from "./session-db.js";
import { assembleSessionMetadata } from "./session-db-record.js";
import { removeSessionTaskState } from "../agent/workplan/store.js";
import { listSessions } from "./session-store.js";
import type { SessionData } from "./session-store.js";
import { deleteChatImagesAtAnthropic } from "../provider/anthropic-image-files.js";
import { toError } from "../utils/unknown-error.js";

/** Success means all required cleanup completed, including every persisted copy. */
export interface DeleteSessionResult {
  ok: boolean;
  error?: Error;
}

/** The session's `.events.jsonl` sidecar. */
function unlinkEventsSidecar(eventsPath: string): void {
  try {
    unlinkSync(eventsPath);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
  }
}

/** Keep the transcript as retry identity until async confirmation and cleanup finish. */
export async function deleteSession(
  id: string,
  options: {
    extraDirs?: string[];
    beforeDelete?: (records: readonly SessionData[]) => void | Promise<void>;
    cleanup?: (records: readonly SessionData[]) => void;
  } = {}
): Promise<DeleteSessionResult> {
  try {
    if (!isValidSessionId(id)) throw new Error("Invalid session identity");
    const db = ensureSessionDb();
    const dirs = [
      ...new Set([getSessionsDir(), ...(options.extraDirs ?? [])].map(canonicalizeSessionWorkspace))
    ];
    const row = getSessionRow(db, id);
    const snapshots = dirs.flatMap((dir) => {
      const filePath = resolveSessionFilePath(dir, id);
      const outcome = readVersionedStoreOutcomeSync(filePath, {
        schemaVersion: SESSION_SCHEMA_VERSION,
        validate: isValidSessionData,
        legacy: isValidSessionData
      });
      if (outcome.state === "missing") return [];
      if (outcome.state === "io") throw outcome.cause;
      if (outcome.state !== "ok") throw new Error(`Cannot delete session: ${outcome.state}`);
      if (outcome.data.id !== id) throw new Error("Session file identity mismatch");
      return [{ filePath, raw: readFileSync(filePath, "utf8"), record: outcome.data }];
    });
    // Hooks always run — even with nothing persisted — so the caller can
    // still dispose a live scope of a chat that never reached the store
    // (an unsaved chat deleted from the sidebar must not linger and autosave
    // itself back after the delete returned).
    const rowRecord = row ? assembleSessionMetadata(row) : null;
    const records = [...(rowRecord ? [rowRecord] : []), ...snapshots.map(({ record }) => record)];
    const sameWorkspace = createSessionWorkspaceMatcher(records[0]?.workspaceRoot);
    if (records.some((record) => !sameWorkspace(record.workspaceRoot))) {
      throw new Error("Session copies belong to different workspaces");
    }
    await options.beforeDelete?.(records);
    for (const dir of dirs) {
      const filePath = resolveSessionFilePath(dir, id);
      if (!snapshots.some((snapshot) => snapshot.filePath === filePath) && existsSync(filePath)) {
        throw new Error("Session appeared during deletion; retry after stopping active writes");
      }
    }
    for (const snapshot of snapshots) {
      if (readFileSync(snapshot.filePath, "utf8") !== snapshot.raw) {
        throw new Error("Session changed during deletion; stop active writes and retry");
      }
    }
    if (row && getSessionRow(db, id)?.updatedAt !== row.updatedAt) {
      throw new Error("Session changed during deletion; stop active writes and retry");
    }
    options.cleanup?.(records);
    // Remove all sidecars before ANY primary copy, including configured/legacy roots.
    for (const dir of dirs) {
      unlinkEventsSidecar(resolveSessionEventsPath(dir, id));
    }
    for (const snapshot of snapshots) {
      unlinkSync(snapshot.filePath);
    }
    // Its task state (workplan …) in every checkout the conversation worked in.
    for (const record of records) {
      for (const root of [record.workspaceRoot, record.worktreePath]) {
        if (root) removeSessionTaskState(root, id);
      }
    }
    // The row goes last: it is the retry identity once the copies are gone.
    withSessionTx(db, () => deleteSessionRow(db, id));
    sessionTranscriptCache.invalidate(id);
    deleteChatImagesAtAnthropic(id);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: toError(error) };
  }
}

/** Batch deletion uses the same identity-last completion contract as a single session. */
export async function deleteSessionsForWorkspace(
  workspaceRoot: string,
  hooks: {
    /** Runs once the session validated as deletable and nothing changed — see `deleteSession`. */
    cleanup?: (id: string) => void;
    onDeleted?: (id: string) => void;
  } = {}
): Promise<string[]> {
  const target = workspaceRoot.trim();
  if (!target) return [];
  const deletedIds: string[] = [];
  const inScope = createSessionWorkspaceMatcher(target);
  for (const session of listSessions(target)) {
    const outcome = await deleteSession(session.id, {
      beforeDelete: (records) => {
        if (records.some((record) => !inScope(record.workspaceRoot))) {
          throw new Error("Session copies belong to different workspaces");
        }
      },
      ...(hooks.cleanup ? { cleanup: () => hooks.cleanup?.(session.id) } : {})
    });
    if (!outcome.ok) throw outcome.error ?? new Error("Session cleanup incomplete");
    hooks.onDeleted?.(session.id);
    deletedIds.push(session.id);
  }
  return deletedIds;
}
