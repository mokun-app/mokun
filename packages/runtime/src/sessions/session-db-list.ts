import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

import { noteSuppressedError } from "../utils/unknown-error.js";
import { previewSelect } from "./session-db-preview.js";
import { prepared, sessionDbPathFor } from "./session-db.js";

/** Every folder a stored session ran in; empty when the database cannot be read. */
export function storedWorkspaceRoots(sessionsDir: string): string[] {
  const file = sessionDbPathFor(sessionsDir);
  if (!existsSync(file)) return [];
  try {
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      const rows = db
        .prepare("SELECT DISTINCT workspace_root FROM sessions WHERE workspace_root IS NOT NULL")
        .all() as Array<{ workspace_root: string }>;
      return rows.map((row) => row.workspace_root);
    } finally {
      db.close();
    }
  } catch (error) {
    noteSuppressedError("session-db-list.storedWorkspaceRoots", error, "probe");
    return [];
  }
}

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
  headless: number | null;
  messageCount: number;
  /** One-line start of the newest answer (`session-preview.ts`); null when none is stored. */
  preview: string | null;
}

const LIST_COLUMNS = `id, title, workspace_root, project_name, worktree_path, branch_name,
  updated_at, archived_at, pinned_at, origin_json, opened_at, imported_from_json, headless,
  message_count`;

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
    headless: (record.headless as number | null) ?? null,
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
