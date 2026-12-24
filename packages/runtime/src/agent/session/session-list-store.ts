import path from "node:path";
import { createSessionWorkspaceMatcher } from "../../tools/workspace-write/session-workspace-scope.js";
import { readSessionFiling, type SessionFilingFields } from "./session-list-filing.js";
import { isPresentationTitleStub } from "./session-title.js";
import { ensureSessionDb, listSessionRows } from "./session-db.js";
import { feedJsonSessions } from "./session-db-import.js";
import { listSessionListRows, type ListSessionRow } from "./session-db-list.js";
import { readSessionRunOriginColumns, type SessionRunFields } from "./session-run-origin.js";
import { sessionGrantPaths } from "./session-grants.js";

/** Storage listing (recency order); the sidebar order is `orderSessionList`. */
export interface SessionMeta extends SessionFilingFields, SessionRunFields {
  id: string;
  title?: string;
  updatedAt: number;
  messageCount: number;
  projectName?: string;
  workspaceRoot?: string;
  gitBranch?: string;
  worktreePath?: string;
  /** One-line start of the newest answer (`session-preview.ts`); absent for a chat saved before it existed. */
  preview?: string;
}

/**
 * List session metadata. One query over `sessions` — the JSON-era streaming
 * reader walked every transcript byte to answer this. The JSON directory is
 * still fed first so a restored backup or an older peer's file appears.
 */
export function listStoredSessions(workspaceRoot?: string): SessionMeta[] {
  const db = ensureSessionDb();
  feedJsonSessions(db);
  const inScope = createSessionWorkspaceMatcher(workspaceRoot);
  const result: SessionMeta[] = [];
  for (const row of listSessionListRows(db)) {
    if (!inScope(row.workspaceRoot ?? undefined)) continue;
    result.push(toSessionMeta(row));
  }
  return result;
}

/**
 * Every folder a stored chat is granted (its working folder included), read
 * from the records without loading a transcript. A record that cannot be
 * parsed throws: the caller prunes against this list and must not mistake a
 * partial answer for a complete one.
 */
export function listStoredSessionFolders(): string[] {
  const db = ensureSessionDb();
  feedJsonSessions(db);
  const folders = new Set<string>();
  for (const row of listSessionRows(db)) {
    for (const folder of sessionGrantPaths(JSON.parse(row.recordJson) as Record<string, unknown>)) {
      folders.add(folder);
    }
  }
  return [...folders];
}

function toSessionMeta(row: ListSessionRow): SessionMeta {
  const projectName =
    row.projectName ?? (row.workspaceRoot ? path.basename(row.workspaceRoot) : undefined);
  const title = row.title && !isPresentationTitleStub(row.title) ? row.title : undefined;
  return {
    id: row.id,
    updatedAt: row.updatedAt,
    messageCount: row.messageCount,
    ...(title ? { title } : {}),
    ...(projectName ? { projectName } : {}),
    ...(row.workspaceRoot ? { workspaceRoot: row.workspaceRoot } : {}),
    ...(row.gitBranch ? { gitBranch: row.gitBranch } : {}),
    ...(row.worktreePath ? { worktreePath: row.worktreePath } : {}),
    ...(row.preview ? { preview: row.preview } : {}),
    ...readSessionFiling({ archivedAt: row.archivedAt, pinnedAt: row.pinnedAt }),
    ...readSessionRunOriginColumns(row)
  };
}
