/**
 * The session database as the backup sees it, and the project-side state that
 * cannot be rebuilt from the chats: each project folder's workplans
 * (`.mokun/workplan.json`, `.mokun/sessions/<id>/workplan.json`). Checkpoints
 * stay out by size and the knowledge index is rebuilt, so neither is here.
 */
import { existsSync } from "node:fs";
import { lstat, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { isPathInside } from "@mokun/core";

import { projectStateId, rootIdentity } from "../project-state/project-state-dir.js";
import { sessionDbPathFor } from "../agent/session/session-db.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

import {
  redactBackupFileText,
  redactBackupJsonValue,
  type BackupProjectEntry,
  type BackupRedaction
} from "./backup-include.js";

export const PROJECT_STATE_DIR = "project-state";

const WORKPLAN_FILE = /^\.mokun\/(?:sessions\/[A-Za-z0-9._-]+\/)?workplan\.json$/;

/** Only these paths are ever read from or written into a project folder. */
export function isProjectStatePath(relativePosix: string): boolean {
  return WORKPLAN_FILE.test(relativePosix);
}

export const projectIdFor = projectStateId;

/** The list's preview line repeats answer text; a database from before the column has none. */
function redactPreviews(db: DatabaseSync): void {
  const columns = db.prepare("PRAGMA table_info(sessions)").all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === "preview")) return;
  const rows = db
    .prepare("SELECT id, preview FROM sessions WHERE preview IS NOT NULL")
    .all() as Array<{ id: string; preview: string }>;
  const update = db.prepare("UPDATE sessions SET preview = ? WHERE id = ?");
  for (const row of rows) {
    const next = redactBackupJsonValue(row.preview) as string;
    if (next !== row.preview) update.run(next, row.id);
  }
}

/**
 * Rewrite the staged session snapshot in place: API key fields never stay in
 * a session record, and at the `secrets` level every message and record also
 * loses secret-looking text. Returns the project folders its sessions name.
 */
export function prepareSessionSnapshot(file: string, level: BackupRedaction): string[] {
  const db = new DatabaseSync(file);
  try {
    // What a redaction replaces must not stay behind in the file's free pages.
    db.exec("PRAGMA secure_delete = ON");
    db.exec("BEGIN IMMEDIATE");
    const records = db.prepare("SELECT id, record_json FROM sessions").all() as Array<{
      id: string;
      record_json: string;
    }>;
    const setRecord = db.prepare("UPDATE sessions SET record_json = ? WHERE id = ?");
    for (const row of records) {
      const next = redactBackupFileText("row.jsonl", row.record_json, level);
      if (next !== row.record_json) setRecord.run(next, row.id);
    }
    if (level === "secrets") {
      const messages = db
        .prepare("SELECT session_id, seq, message_json FROM messages")
        .all() as Array<{
        session_id: string;
        seq: number;
        message_json: string;
      }>;
      const setMessage = db.prepare(
        "UPDATE messages SET message_json = ? WHERE session_id = ? AND seq = ?"
      );
      for (const row of messages) {
        const next = redactBackupFileText("row.jsonl", row.message_json, level);
        if (next !== row.message_json) setMessage.run(next, row.session_id, row.seq);
      }
      redactPreviews(db);
    }
    const roots = db
      .prepare("SELECT DISTINCT workspace_root FROM sessions WHERE workspace_root IS NOT NULL")
      .all() as Array<{ workspace_root: string }>;
    db.exec("COMMIT");
    return roots.map((row) => row.workspace_root).filter((root) => path.isAbsolute(root));
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  } finally {
    db.close();
  }
}

/**
 * Project folders this machine already knows, as `rootIdentity` keys: the
 * workspace roots of the live session database. Read before a restore replaces its rows, because the
 * archive's own roots are untrusted input.
 */
export function knownWorkspaceRoots(sessionsDir: string): Set<string> {
  const file = sessionDbPathFor(sessionsDir);
  if (!existsSync(file)) return new Set();
  try {
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      const rows = db
        .prepare("SELECT DISTINCT workspace_root FROM sessions WHERE workspace_root IS NOT NULL")
        .all() as Array<{ workspace_root: string }>;
      return new Set(rows.map((row) => rootIdentity(row.workspace_root)));
    } finally {
      db.close();
    }
  } catch (error) {
    noteSuppressedError("backup-project-state.knownWorkspaceRoots", error, "probe");
    return new Set();
  }
}

export async function isDirectory(dir: string): Promise<boolean> {
  try {
    return (await lstat(dir)).isDirectory();
  } catch (error) {
    noteSuppressedError("backup-project-state.isDirectory", error, "probe");
    return false;
  }
}

async function projectStateFiles(root: string): Promise<string[]> {
  const found: string[] = [];
  if (existsSync(path.join(root, ".mokun", "workplan.json"))) found.push(".mokun/workplan.json");
  const sessionsDir = path.join(root, ".mokun", "sessions");
  const folders = await readdir(sessionsDir, { withFileTypes: true }).catch((error: unknown) => {
    noteSuppressedError("backup-project-state.projectStateFiles", error, "probe");
    return [];
  });
  for (const folder of folders) {
    const rel = `.mokun/sessions/${folder.name}/workplan.json`;
    if (folder.isDirectory() && isProjectStatePath(rel) && existsSync(path.join(root, rel))) {
      found.push(rel);
    }
  }
  return found;
}

/**
 * Copy the known projects' workplans into `<stagingDir>/project-state/<id>/`.
 * A folder inside the data directory is already in the archive; one that is
 * gone is skipped. Symlinked files are not followed.
 */
export async function stageProjectState(
  stagingDir: string,
  configDir: string,
  roots: string[],
  level: BackupRedaction
): Promise<{ projects: BackupProjectEntry[]; fileCount: number }> {
  const projects: BackupProjectEntry[] = [];
  let fileCount = 0;
  for (const root of [...new Set(roots)]) {
    if (root === configDir || isPathInside(configDir, root)) continue;
    if (!(await isDirectory(root))) continue;
    const id = projectIdFor(root);
    let any = false;
    for (const rel of await projectStateFiles(root)) {
      const source = path.join(root, ...rel.split("/"));
      if (!(await lstat(source)).isFile()) continue;
      const dest = path.join(stagingDir, PROJECT_STATE_DIR, id, ...rel.split("/"));
      await mkdir(path.dirname(dest), { recursive: true });
      await writeFile(
        dest,
        redactBackupFileText(rel, await readFile(source, "utf8"), level),
        "utf8"
      );
      fileCount += 1;
      any = true;
    }
    if (any) projects.push({ id, root });
  }
  return { projects, fileCount };
}
