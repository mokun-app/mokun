import type { DatabaseSync } from "node:sqlite";
import { previewSelect } from "./session-db-preview.js";
import { prepared } from "./session-db.js";

/** The columns the sidebar reads — everything else stays out of the query. */
export interface ListSessionRow {
  id: string;
  title: string | null;
  workspaceRoot: string | null;
  projectName: string | null;
  worktreePath: string | null;
  gitBranch: string | null;
  updatedAt: number;
  archivedAt: number | null;
  pinnedAt: number | null;
  originJson: string | null;
  openedAt: string | null;
  importedFromJson: string | null;
  messageCount: number;
  /** One-line start of the newest answer (`session-preview.ts`); null when none is stored. */
  preview: string | null;
}

const LIST_COLUMNS = `id, title, workspace_root, project_name, worktree_path, branch_name,
  updated_at, archived_at, pinned_at, origin_json, opened_at, imported_from_json, message_count`;

function toListSessionRow(record: Record<string, unknown>): ListSessionRow {
  return {
    id: record.id as string,
    title: (record.title as string | null) ?? null,
    workspaceRoot: (record.workspace_root as string | null) ?? null,
    projectName: (record.project_name as string | null) ?? null,
    worktreePath: (record.worktree_path as string | null) ?? null,
    gitBranch: (record.branch_name as string | null) ?? null,
    updatedAt: record.updated_at as number,
    archivedAt: (record.archived_at as number | null) ?? null,
    pinnedAt: (record.pinned_at as number | null) ?? null,
    originJson: (record.origin_json as string | null) ?? null,
    openedAt: (record.opened_at as string | null) ?? null,
    importedFromJson: (record.imported_from_json as string | null) ?? null,
    messageCount: record.message_count as number,
    preview: (record.preview as string | null) ?? null
  };
}

/** Sidebar listing without `record_json`/`activity_hashes` — those never reach it. */
export function listSessionListRows(db: DatabaseSync): ListSessionRow[] {
  const records = prepared(
    db,
    `SELECT ${LIST_COLUMNS}, ${previewSelect(db)} FROM sessions ORDER BY updated_at DESC, id ASC`
  ).all() as Array<Record<string, unknown>>;
  return records.map(toListSessionRow);
}
