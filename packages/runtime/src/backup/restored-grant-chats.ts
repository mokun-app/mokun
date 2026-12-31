/** The folders a chat is bound to: its working folder and, in code mode, its checkout. */

import { existsSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { openSessionDbFile, sessionDbPathFor } from "../sessions/session-db.js";
import type { ApprovalMode } from "../contracts/permission-types.js";
import { sessionWorkingFolder } from "../sessions/session-grants.js";
import { isValidSessionId } from "../workspace/session-id.js";
import { sessionWorktreeHomes } from "../tools/session-worktree-homes.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";
import { SESSION_DB_BACKUP_PATH } from "./backup-include.js";
import { ownedGrant, passes, type Owner, type Sieve } from "./restored-grant-sieve.js";
import { readJsonRecord } from "./restored-grant-store.js";

const FULL_AUTO: ApprovalMode = "full-auto";

export interface ChatSieveInput {
  configDir: string;
  stageDir: string;
  mode: "merge" | "replace";
  archived: string[];
  localChatIds: ReadonlySet<string>;
}

/** What a chat's stored form says about where it works. */
interface ChatFolders {
  /** Carries `workingFolder` / `grants`. */
  record: Record<string, unknown>;
  workspaceRoot?: unknown;
  repoRoot?: unknown;
  worktreePath?: unknown;
  gitBranch?: unknown;
}

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.length > 0 ? value : undefined;

/** Which of a chat's folders may not arrive. */
function sieveChat(
  sieve: Sieve,
  id: string,
  chat: ChatFolders,
  lands: boolean
): { folder: boolean; worktree: boolean } {
  const roots = [chat.workspaceRoot, chat.repoRoot].flatMap((root) => text(root) ?? []);
  const owner: Owner = { type: "chat", id, roots };
  const folder = sessionWorkingFolder(chat.record);
  const worktree = text(chat.worktreePath);
  // A checkout needs no confirmation only where Mokun makes them.
  const home = text(chat.workspaceRoot) ?? text(chat.repoRoot);
  const slots: Owner = { ...owner, roots: home ? sessionWorktreeHomes(home) : [] };
  const branch = text(chat.gitBranch);
  return {
    folder: !!folder && !passes(sieve, owner, ownedGrant(owner, "working-folder", folder), lands),
    worktree:
      !!worktree &&
      !passes(
        sieve,
        slots,
        { ...ownedGrant(slots, "worktree", worktree), ...(branch ? { branch } : {}) },
        lands
      )
  };
}

function withoutWorkingFolder(record: Record<string, unknown>): Record<string, unknown> {
  const { workingFolder: _folder, grants: _grants, ...rest } = record;
  return rest;
}

/**
 * What of a chat's record may land: no unconfirmed folder, and never a mode that runs
 * actions without asking — that is picked on this machine. The same object when all may.
 */
function landingRecord(
  record: Record<string, unknown>,
  dropFolder: boolean
): Record<string, unknown> {
  const next = dropFolder ? withoutWorkingFolder(record) : record;
  if (next.approvalMode !== FULL_AUTO) return next;
  const { approvalMode: _mode, ...rest } = next;
  return rest;
}

/** The stored record, or undefined when its text is damaged. */
function parsedRecord(json: string): unknown {
  try {
    return JSON.parse(json) as unknown;
  } catch (error) {
    noteSuppressedError("restored-grant-chats.parsedRecord", error, "best-effort");
    return undefined;
  }
}

interface ChatRow {
  id: string;
  record_json: string;
  workspace_root: string | null;
  repo_root: string | null;
  worktree_path: string | null;
  branch_name: string | null;
}

const chatRows = (db: DatabaseSync): ChatRow[] =>
  db
    .prepare(
      "SELECT id, record_json, workspace_root, repo_root, worktree_path, branch_name FROM sessions"
    )
    .all() as unknown as ChatRow[];

const rowFolders = (row: ChatRow, record: Record<string, unknown>): ChatFolders => ({
  record,
  workspaceRoot: row.workspace_root,
  repoRoot: row.repo_root,
  worktreePath: row.worktree_path,
  gitBranch: row.branch_name
});

/** Chat ids the archive's two copies could and could not give. */
interface Readability {
  read: Set<string>;
  damaged: Set<string>;
}

function sieveRow(sieve: Sieve, db: DatabaseSync, row: ChatRow, lands: boolean): void {
  const record = parsedRecord(row.record_json);
  if (!isRecord(record)) return;
  const held = sieveChat(sieve, row.id, rowFolders(row, record), lands);
  const next = landingRecord(record, held.folder);
  if (next !== record) {
    db.prepare("UPDATE sessions SET record_json = ? WHERE id = ?").run(
      JSON.stringify(next),
      row.id
    );
  }
  if (!held.worktree) return;
  db.prepare(
    "UPDATE sessions SET worktree_path = NULL, branch_name = NULL, repo_root = NULL WHERE id = ?"
  ).run(row.id);
}

function sieveChatRows(sieve: Sieve, input: ChatSieveInput, seen: Readability): void {
  if (!input.archived.includes(SESSION_DB_BACKUP_PATH)) return;
  const db = openSessionDbFile(path.join(input.stageDir, ...SESSION_DB_BACKUP_PATH.split("/")));
  try {
    for (const row of chatRows(db)) {
      const lands = input.mode === "replace" || !input.localChatIds.has(row.id);
      // An unreadable record cannot be checked for grants, so the row stays out: a
      // chat of the same id here is kept, and the archive's file copy can still bring it.
      if (parsedRecord(row.record_json) === undefined) {
        db.prepare("DELETE FROM sessions WHERE id = ?").run(row.id);
        if (lands) seen.damaged.add(row.id);
        continue;
      }
      seen.read.add(row.id);
      sieveRow(sieve, db, row, lands);
    }
  } finally {
    db.close();
  }
}

/** One per-chat archive copy, which a restore also reads chats from; false when it stays out. */
async function sieveChatFile(
  sieve: Sieve,
  input: ChatSieveInput,
  relativePosix: string,
  id: string,
  seen: Readability
): Promise<boolean> {
  const staged = path.join(input.stageDir, ...relativePosix.split("/"));
  const present = existsSync(path.join(input.configDir, ...relativePosix.split("/")));
  const lands = (input.mode === "replace" || !present) && !input.localChatIds.has(id);
  const file = readJsonRecord(staged);
  if (!file) {
    if (lands) seen.damaged.add(id);
    await rm(staged, { force: true });
    return false;
  }
  seen.read.add(id);
  const envelope = isRecord(file.data);
  const record = envelope ? (file.data as Record<string, unknown>) : file;
  const held = sieveChat(sieve, id, { ...record, record }, lands);
  let next = landingRecord(record, held.folder);
  if (next === record && !held.worktree) return true;
  if (held.worktree) {
    const { worktreePath: _path, gitBranch: _branch, repoRoot: _repo, ...rest } = next;
    next = rest;
  }
  await writeFile(staged, JSON.stringify(envelope ? { ...file, data: next } : next), "utf8");
  return true;
}

/**
 * Strip the archive's chats. `leftOut` are files that must not be applied;
 * `unreadable` counts the chats no copy of the archive could give.
 */
export async function sieveChats(
  sieve: Sieve,
  input: ChatSieveInput
): Promise<{ leftOut: Set<string>; unreadable: number }> {
  const seen: Readability = { read: new Set(), damaged: new Set() };
  const leftOut = new Set<string>();
  sieveChatRows(sieve, input, seen);
  for (const relativePosix of input.archived) {
    const id = /^sessions\/([^/]+)\.json$/.exec(relativePosix)?.[1];
    if (!isValidSessionId(id)) continue;
    if (!(await sieveChatFile(sieve, input, relativePosix, id, seen))) leftOut.add(relativePosix);
  }
  const unreadable = [...seen.damaged].filter((id) => !seen.read.has(id)).length;
  return { leftOut, unreadable };
}

/** Every folder a chat of this machine is bound to, as grants set aside from nothing. */
export function collectChatGrants(configDir: string, sieve: Sieve): void {
  const file = sessionDbPathFor(path.join(configDir, "sessions"));
  if (!existsSync(file)) return;
  const db = openSessionDbFile(file);
  try {
    for (const row of chatRows(db)) {
      // A damaged record grants nothing a runtime could read.
      const record = parsedRecord(row.record_json);
      const folders = rowFolders(row, isRecord(record) ? record : {});
      sieveChat(sieve, row.id, { ...folders, workspaceRoot: null, repoRoot: null }, true);
    }
  } finally {
    db.close();
  }
}
