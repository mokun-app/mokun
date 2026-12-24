/**
 * Folder grants a restore brought back that the user has not confirmed yet.
 *
 * A grant listed here is in none of the places a grant is read from (project
 * index, project manifest, chat record, remembered folders), so nothing has to
 * check this file to refuse it. Confirming writes it back where it belongs;
 * dropping forgets it. The list lives in the data folder, out of the agent's
 * reach, and travels with a backup.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { openSessionDbFile, sessionDbPathFor } from "../agent/session-db.js";
import { sessionWorkingFolder } from "../agent/session-grants.js";
import { validateWorkingFolderGrant } from "../chat/chat-working-folder-policy.js";
import { CHAT_PROJECTS_DIR, CHAT_PROJECT_INDEX_FILE } from "../chat/chat-session-layout.js";
import { makeWorkspaceGrant } from "../tools/definitions/handlers/sandbox-roots.js";
import { writeFileAtomic } from "../utils/atomic-write.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";

export const PENDING_GRANTS_FILE = "restore-pending-grants.json";

const GRANT_KINDS = ["working-folder", "read-only", "memory-link", "allowed-path"] as const;
const OWNER_TYPES = ["project", "design-folder", "chat", "app"] as const;

export type RestoredGrantKind = (typeof GRANT_KINDS)[number];
export type RestoredGrantOwnerType = (typeof OWNER_TYPES)[number];

export interface RestoredGrant {
  kind: RestoredGrantKind;
  ownerType: RestoredGrantOwnerType;
  /** Project, design folder or chat id; empty for `app`. */
  ownerId: string;
  /** The folder. A memory link may instead be the id of the project it reads. */
  path: string;
  access: "read" | "write";
  label?: string;
  /** `allowed-path` only: the project the remembered folder is tied to. */
  project?: string;
}

/** A pending grant as a client shows it. */
export interface PendingFolderGrant extends RestoredGrant {
  id: string;
  /** Current name of the project, design folder or chat; absent for `app`. */
  ownerName?: string;
  /** `memory-link` naming a project: that project's current name. */
  linkName?: string;
}

export function restoredGrantId(grant: RestoredGrant): string {
  const { kind, ownerType, ownerId, access, project = "", path: folder } = grant;
  const key = [kind, ownerType, ownerId, access, project, folder];
  return createHash("sha256").update(JSON.stringify(key)).digest("hex").slice(0, 16);
}

function parseGrant(raw: unknown): RestoredGrant | null {
  if (!isRecord(raw)) return null;
  const { kind, ownerType, ownerId, path: folder, access, label, project } = raw;
  if (!GRANT_KINDS.includes(kind as RestoredGrantKind)) return null;
  if (!OWNER_TYPES.includes(ownerType as RestoredGrantOwnerType)) return null;
  if (typeof ownerId !== "string" || typeof folder !== "string" || !folder) return null;
  return {
    kind: kind as RestoredGrantKind,
    ownerType: ownerType as RestoredGrantOwnerType,
    ownerId,
    path: folder,
    access: access === "write" ? "write" : "read",
    ...(typeof label === "string" ? { label } : {}),
    ...(typeof project === "string" ? { project } : {})
  };
}

/** A JSON file as a record; null when missing or unreadable. */
export function readJsonRecord(file: string): Record<string, unknown> | null {
  if (!existsSync(file)) return null;
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    return isRecord(parsed) ? parsed : null;
  } catch (error) {
    noteSuppressedError("restored-grant-store.readJsonRecord", error, "probe");
    return null;
  }
}

export function loadRestoredGrants(dir: string): RestoredGrant[] {
  const grants = readJsonRecord(path.join(dir, PENDING_GRANTS_FILE))?.grants;
  if (!Array.isArray(grants)) return [];
  return grants.flatMap((entry) => parseGrant(entry) ?? []);
}

export function saveRestoredGrants(dir: string, grants: readonly RestoredGrant[]): void {
  const unique = new Map(grants.map((grant) => [restoredGrantId(grant), grant]));
  writeFileAtomic(
    path.join(dir, PENDING_GRANTS_FILE),
    `${JSON.stringify({ version: 1, grants: [...unique.values()] }, null, 2)}\n`
  );
}

interface OwnerNames {
  projects: Map<string, string>;
  folders: Map<string, string>;
  chats: Map<string, string>;
}

function namesById(entries: unknown): Map<string, string> {
  const names = new Map<string, string>();
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (isRecord(entry) && typeof entry.id === "string") {
      names.set(entry.id, typeof entry.name === "string" ? entry.name : entry.id);
    }
  }
  return names;
}

function chatTitles(configDir: string): Map<string, string> {
  const file = sessionDbPathFor(path.join(configDir, "sessions"));
  if (!existsSync(file)) return new Map();
  const db = openSessionDbFile(file);
  try {
    const rows = db.prepare("SELECT id, title FROM sessions").all() as Array<{
      id: string;
      title: string | null;
    }>;
    return new Map(rows.map((row) => [row.id, row.title ?? ""]));
  } finally {
    db.close();
  }
}

function ownerNames(configDir: string): OwnerNames {
  const index = readJsonRecord(path.join(configDir, CHAT_PROJECTS_DIR, CHAT_PROJECT_INDEX_FILE));
  return {
    projects: namesById(index?.projects),
    folders: namesById(index?.designFolders),
    chats: chatTitles(configDir)
  };
}

/** The grant as a client shows it, or null when its project or chat is gone. */
function described(grant: RestoredGrant, names: OwnerNames): PendingFolderGrant | null {
  const namesByType = {
    project: names.projects,
    "design-folder": names.folders,
    chat: names.chats
  };
  const owners = grant.ownerType === "app" ? undefined : namesByType[grant.ownerType];
  if (owners && !owners.has(grant.ownerId)) return null;
  const name = owners?.get(grant.ownerId);
  const linkName = grant.kind === "memory-link" ? names.projects.get(grant.path) : undefined;
  return {
    ...grant,
    id: restoredGrantId(grant),
    ...(name !== undefined ? { ownerName: name } : {}),
    ...(linkName !== undefined ? { linkName } : {})
  };
}

/** `grants` as a client shows them, without those whose project or chat is gone. */
export function describeRestoredGrants(
  configDir: string,
  grants: readonly RestoredGrant[]
): PendingFolderGrant[] {
  if (grants.length === 0) return [];
  const names = ownerNames(configDir);
  return grants.flatMap((grant) => described(grant, names) ?? []);
}

/** The user chose or cleared this owner's working folder: nothing restored waits to replace it. */
export function dropRestoredWorkingFolder(
  configDir: string,
  ownerType: RestoredGrantOwnerType,
  ownerId: string
): void {
  const grants = loadRestoredGrants(configDir);
  const kept = grants.filter(
    (g) => g.kind !== "working-folder" || g.ownerType !== ownerType || g.ownerId !== ownerId
  );
  if (kept.length !== grants.length) saveRestoredGrants(configDir, kept);
}

/** True when the project now has a working folder other than `folder`. */
export function hasOtherWorkingFolder(configDir: string, id: string, folder: string): boolean {
  const index = readJsonRecord(path.join(configDir, CHAT_PROJECTS_DIR, CHAT_PROJECT_INDEX_FILE));
  const projects: unknown[] = Array.isArray(index?.projects) ? index.projects : [];
  const project = projects.filter(isRecord).find((entry) => entry.id === id);
  const current = isRecord(project?.workingFolder) ? project.workingFolder.path : undefined;
  return typeof current === "string" && path.resolve(current) !== path.resolve(folder);
}

/** Forget the grants with these ids (all of them without `ids`). */
export function removePendingFolderGrants(configDir: string, ids?: ReadonlySet<string>): void {
  const kept = ids ? loadRestoredGrants(configDir).filter((g) => !ids.has(restoredGrantId(g))) : [];
  saveRestoredGrants(configDir, kept);
}

/**
 * Give a stored chat its working folder again. The row moves on by one tick, so
 * a runtime holding the chat adopts the folder without the chat list moving.
 * Returns why the folder cannot be granted, else null.
 */
export function grantStoredChatFolder(
  configDir: string,
  sessionId: string,
  folder: string
): string | null {
  const checked = validateWorkingFolderGrant(folder);
  if (!checked.ok) return checked.error;
  const db = openSessionDbFile(sessionDbPathFor(path.join(configDir, "sessions")));
  try {
    const row = db.prepare("SELECT record_json FROM sessions WHERE id = ?").get(sessionId) as
      { record_json: string } | undefined;
    if (!row) return "That chat no longer exists.";
    const record = JSON.parse(row.record_json) as Record<string, unknown>;
    // A folder the user picked since the restore is theirs; it is not replaced.
    const current = sessionWorkingFolder(record);
    if (current && current !== checked.path) return "That chat has another working folder now.";
    const next = {
      ...record,
      workingFolder: checked.path,
      grants: [makeWorkspaceGrant("working-folder", checked.path, "write")]
    };
    db.prepare(
      "UPDATE sessions SET record_json = ?, rev = rev + 1, updated_at = updated_at + 1 WHERE id = ?"
    ).run(JSON.stringify(next), sessionId);
    return null;
  } finally {
    db.close();
  }
}
