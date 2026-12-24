/**
 * Taking the folder grants out of a staged backup before any of it is applied:
 * a restore brings back what a project or chat says, not the access to folders
 * outside its own that nothing on this machine granted. What is taken out waits
 * in the pending list (`restored-grant-store.ts`).
 *
 * A grant already active here stays. A record the restore will not use (merge
 * keeps the local project, manifest or chat) adds nothing to the list.
 */

import { existsSync, readdirSync, realpathSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";

import { isPathInsideOrSame } from "@mokun/core";

import { openSessionDbFile, sessionDbPathFor } from "../agent/session-db.js";
import { sessionWorkingFolder } from "../agent/session-grants.js";
import {
  CHAT_PROJECT_FOLDERS_DIR,
  CHAT_PROJECT_INDEX_FILE,
  CHAT_PROJECT_MANIFEST,
  CHAT_PROJECTS_DIR
} from "../chat/chat-session-layout.js";
import { loadAllowedPathEntries, saveAllowedPathEntries } from "../permissions/path-allowlist.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";
import { SESSION_DB_BACKUP_PATH } from "./backup-include.js";
import {
  describeRestoredGrants,
  loadRestoredGrants,
  readJsonRecord,
  restoredGrantId,
  saveRestoredGrants,
  type PendingFolderGrant,
  type RestoredGrant,
  type RestoredGrantOwnerType
} from "./restored-grant-store.js";

/** Folder of the design projects' shared folders, beside the chat project folders. */
const DESIGN_FOLDERS_DIR = "Design Folders";
const ALLOWED_PATHS_FILE = "allowed-write-paths.json";

export interface WithholdInput {
  configDir: string;
  stageDir: string;
  mode: "merge" | "replace";
  /** Staged files, posix paths below `stageDir`. */
  archived: string[];
  /** Chats this machine holds; a merge keeps them as they are. */
  localChatIds: ReadonlySet<string>;
}

interface Owner {
  type: RestoredGrantOwnerType;
  id: string;
  /** The folder whose insides need no grant of their own. */
  roots: string[];
}

/** What is granted here today, and the grants taken out of the archive. */
interface Sieve {
  active: ReadonlySet<string>;
  taken: RestoredGrant[];
}

function resolved(folder: string): string {
  try {
    return realpathSync(folder);
  } catch (error) {
    noteSuppressedError("restored-grant-withhold.resolved", error, "probe");
    return path.resolve(folder);
  }
}

/** True when `grant` may arrive as it is; otherwise it is set aside. */
function passes(sieve: Sieve, owner: Owner, grant: RestoredGrant, record: boolean): boolean {
  const inside =
    path.isAbsolute(grant.path) &&
    owner.roots.some((root) => isPathInsideOrSame(resolved(root), resolved(grant.path)));
  if (inside || sieve.active.has(restoredGrantId(grant))) return true;
  if (record) sieve.taken.push(grant);
  return false;
}

function ownedGrant(
  owner: Owner,
  kind: RestoredGrant["kind"],
  folder: string,
  label?: unknown
): RestoredGrant {
  return {
    kind,
    ownerType: owner.type,
    ownerId: owner.id,
    path: folder,
    access: kind === "working-folder" ? "write" : "read",
    ...(typeof label === "string" ? { label } : {})
  };
}

/** The project or design folder record without the grants that may not arrive. */
function sieveRecord(
  sieve: Sieve,
  owner: Owner,
  entry: Record<string, unknown>,
  record: boolean
): { next: Record<string, unknown>; changed: boolean } {
  const next = { ...entry };
  let changed = false;
  const working = isRecord(entry.workingFolder) ? entry.workingFolder : null;
  if (working && typeof working.path === "string") {
    const grant = ownedGrant(owner, "working-folder", working.path, working.label);
    if (!passes(sieve, owner, grant, record)) {
      delete next.workingFolder;
      changed = true;
    }
  }
  if (Array.isArray(entry.readOnlyPaths)) {
    const kept = entry.readOnlyPaths.filter((item: unknown) => {
      if (!isRecord(item) || typeof item.path !== "string" || item.enabled === false) return true;
      const grant = ownedGrant(owner, "read-only", item.path.trim(), item.label);
      return passes(sieve, owner, grant, record);
    });
    if (kept.length !== entry.readOnlyPaths.length) {
      next.readOnlyPaths = kept;
      changed = true;
    }
  }
  if (Array.isArray(entry.memoryLinks)) {
    const kept = entry.memoryLinks.filter(
      (link: unknown) =>
        typeof link !== "string" ||
        link === owner.id ||
        passes(sieve, owner, ownedGrant(owner, "memory-link", link.trim()), record)
    );
    if (kept.length !== entry.memoryLinks.length) {
      next.memoryLinks = kept;
      changed = true;
    }
  }
  return { next, changed };
}

/** A project lives under this machine's data folder, wherever the archive's was. */
function ownRoot(configDir: string, type: RestoredGrantOwnerType, entry: Record<string, unknown>) {
  if (type === "design-folder") {
    return path.join(configDir, CHAT_PROJECTS_DIR, DESIGN_FOLDERS_DIR, String(entry.id));
  }
  const rootPath = typeof entry.rootPath === "string" ? entry.rootPath : "";
  const name = rootPath.split(/[\\/]/).at(-1) || String(entry.id);
  return path.join(configDir, CHAT_PROJECTS_DIR, CHAT_PROJECT_FOLDERS_DIR, path.basename(name));
}

function indexOwner(
  configDir: string,
  type: RestoredGrantOwnerType,
  entry: Record<string, unknown>
): Owner {
  return { type, id: String(entry.id), roots: [ownRoot(configDir, type, entry)] };
}

const INDEX_LISTS = [
  ["projects", "project"],
  ["designFolders", "design-folder"]
] as const;

const INDEX_REL = `${CHAT_PROJECTS_DIR}/${CHAT_PROJECT_INDEX_FILE}`;

function fileIn(dir: string, relativePosix: string): string {
  return path.join(dir, ...relativePosix.split("/"));
}

async function sieveIndex(sieve: Sieve, input: WithholdInput): Promise<void> {
  const staged = readJsonRecord(fileIn(input.stageDir, INDEX_REL));
  if (!input.archived.includes(INDEX_REL) || !staged) return;
  const local = readJsonRecord(fileIn(input.configDir, INDEX_REL));
  let changed = false;
  for (const [key, type] of INDEX_LISTS) {
    const entries = staged[key];
    if (!Array.isArray(entries)) continue;
    const held = local?.[key];
    const kept: unknown[] = input.mode === "merge" && Array.isArray(held) ? held : [];
    const localIds = new Set(kept.map((e) => (isRecord(e) ? e.id : undefined)));
    staged[key] = entries.map((entry: unknown) => {
      if (!isRecord(entry) || typeof entry.id !== "string") return entry;
      const owner = indexOwner(input.configDir, type, entry);
      const result = sieveRecord(sieve, owner, entry, !localIds.has(entry.id));
      changed ||= result.changed;
      return result.next;
    });
  }
  if (changed) {
    await writeFile(fileIn(input.stageDir, INDEX_REL), JSON.stringify(staged, null, 2), "utf8");
  }
}

/** `<Chat Projects>/<Projects|Design Folders>/<folder>/<manifest>`, else null. */
function manifestOwnerType(relativePosix: string): RestoredGrantOwnerType | null {
  const parts = relativePosix.split("/");
  if (parts.length !== 4 || parts[0] !== CHAT_PROJECTS_DIR) return null;
  if (parts[1] === CHAT_PROJECT_FOLDERS_DIR) {
    return parts[3] === CHAT_PROJECT_MANIFEST ? "project" : null;
  }
  // The design folder manifest is the one Mokun dot file in such a folder.
  const isManifest = parts[3]!.startsWith(".mokun-") && parts[3]!.endsWith(".json");
  return parts[1] === DESIGN_FOLDERS_DIR && isManifest ? "design-folder" : null;
}

async function sieveManifests(sieve: Sieve, input: WithholdInput): Promise<void> {
  for (const relativePosix of input.archived) {
    const type = manifestOwnerType(relativePosix);
    if (!type) continue;
    const manifest = readJsonRecord(fileIn(input.stageDir, relativePosix));
    if (!manifest) continue;
    const folder = relativePosix.split("/")[2]!;
    const id = typeof manifest.id === "string" ? manifest.id : folder;
    const owner: Owner = {
      type,
      id,
      roots: [path.dirname(fileIn(input.configDir, relativePosix))]
    };
    const lands = input.mode === "replace" || !existsSync(fileIn(input.configDir, relativePosix));
    const result = sieveRecord(sieve, owner, manifest, lands);
    if (!result.changed) continue;
    const text = JSON.stringify(result.next, null, 2);
    await writeFile(fileIn(input.stageDir, relativePosix), text, "utf8");
  }
}

/** The chat record without a working folder that may not arrive, or null to leave it. */
function sieveChat(
  sieve: Sieve,
  id: string,
  record: Record<string, unknown>,
  lands: boolean
): Record<string, unknown> | null {
  const folder = sessionWorkingFolder(record);
  if (!folder) return null;
  const roots = [record.workspaceRoot, record.repoRoot].filter(
    (root): root is string => typeof root === "string" && root.length > 0
  );
  const owner: Owner = { type: "chat", id, roots };
  if (passes(sieve, owner, ownedGrant(owner, "working-folder", folder), lands)) return null;
  const { workingFolder: _folder, grants: _grants, ...rest } = record;
  return rest;
}

/** The stored record, or undefined when its text is damaged. */
function parsedRecord(json: string): unknown {
  try {
    return JSON.parse(json) as unknown;
  } catch (error) {
    noteSuppressedError("restored-grant-withhold.parsedRecord", error, "best-effort");
    return undefined;
  }
}

function sieveChatRows(sieve: Sieve, input: WithholdInput): void {
  if (!input.archived.includes(SESSION_DB_BACKUP_PATH)) return;
  const db = openSessionDbFile(fileIn(input.stageDir, SESSION_DB_BACKUP_PATH));
  try {
    const rows = db.prepare("SELECT id, record_json FROM sessions").all() as Array<{
      id: string;
      record_json: string;
    }>;
    const update = db.prepare("UPDATE sessions SET record_json = ? WHERE id = ?");
    const leaveOut = db.prepare("DELETE FROM sessions WHERE id = ?");
    for (const row of rows) {
      const record = parsedRecord(row.record_json);
      // An unreadable record cannot be checked for grants, so the row stays out: a
      // chat of the same id here is kept, and the archive's file copy can still bring it.
      if (record === undefined) leaveOut.run(row.id);
      if (!isRecord(record)) continue;
      const lands = input.mode === "replace" || !input.localChatIds.has(row.id);
      const next = sieveChat(sieve, row.id, record, lands);
      if (next) update.run(JSON.stringify(next), row.id);
    }
  } finally {
    db.close();
  }
}

/** The per-chat archive copies, which a restore also reads chats from. */
async function sieveChatFiles(sieve: Sieve, input: WithholdInput): Promise<void> {
  for (const relativePosix of input.archived) {
    const match = /^sessions\/([^/]+)\.json$/.exec(relativePosix);
    if (!match) continue;
    const file = readJsonRecord(fileIn(input.stageDir, relativePosix));
    if (!file) continue;
    const envelope = isRecord(file.data);
    const record = envelope ? (file.data as Record<string, unknown>) : file;
    const id = match[1]!;
    const lands = !existsSync(fileIn(input.configDir, relativePosix)) || input.mode === "replace";
    const next = sieveChat(sieve, id, record, lands && !input.localChatIds.has(id));
    if (!next) continue;
    const text = JSON.stringify(envelope ? { ...file, data: next } : next);
    await writeFile(fileIn(input.stageDir, relativePosix), text, "utf8");
  }
}

function sieveAllowedPaths(sieve: Sieve, input: WithholdInput): void {
  if (!input.archived.includes(ALLOWED_PATHS_FILE)) return;
  const lands =
    input.mode === "replace" || !existsSync(fileIn(input.configDir, ALLOWED_PATHS_FILE));
  const entries = loadAllowedPathEntries(input.stageDir);
  const kept = entries.filter((entry) => {
    const owner: Owner = { type: "app", id: "", roots: entry.project ? [entry.project] : [] };
    const grant: RestoredGrant = {
      ...ownedGrant(owner, "allowed-path", entry.pathPrefix),
      access: entry.access,
      ...(entry.project ? { project: entry.project } : {})
    };
    return passes(sieve, owner, grant, lands);
  });
  if (kept.length !== entries.length) saveAllowedPathEntries(input.stageDir, kept);
}

/** Every grant of one project or design folder record, as ids. */
function collectRecord(into: RestoredGrant[], owner: Owner, entry: Record<string, unknown>): void {
  const all: Sieve = { active: new Set(), taken: into };
  sieveRecord(all, { ...owner, roots: [] }, entry, true);
}

function activeInProjects(configDir: string, into: RestoredGrant[]): void {
  const index = readJsonRecord(fileIn(configDir, INDEX_REL));
  for (const [key, type] of INDEX_LISTS) {
    const entries = index?.[key];
    for (const entry of Array.isArray(entries) ? entries : []) {
      if (!isRecord(entry) || typeof entry.id !== "string") continue;
      collectRecord(into, indexOwner(configDir, type, entry), entry);
    }
  }
  const base = path.join(configDir, CHAT_PROJECTS_DIR, CHAT_PROJECT_FOLDERS_DIR);
  if (!existsSync(base)) return;
  for (const folder of readdirSync(base)) {
    const manifest = readJsonRecord(path.join(base, folder, CHAT_PROJECT_MANIFEST));
    if (!manifest) continue;
    const id = typeof manifest.id === "string" ? manifest.id : folder;
    collectRecord(into, { type: "project", id, roots: [] }, manifest);
  }
}

function activeInChats(configDir: string, into: RestoredGrant[]): void {
  const file = sessionDbPathFor(path.join(configDir, "sessions"));
  if (!existsSync(file)) return;
  const db = openSessionDbFile(file);
  try {
    const rows = db.prepare("SELECT id, record_json FROM sessions").all() as Array<{
      id: string;
      record_json: string;
    }>;
    for (const row of rows) {
      // A damaged record grants nothing a runtime could read.
      const record = parsedRecord(row.record_json);
      if (!isRecord(record)) continue;
      const all: Sieve = { active: new Set(), taken: into };
      sieveChat(all, row.id, { ...record, workspaceRoot: "", repoRoot: "" }, true);
    }
  } finally {
    db.close();
  }
}

/** Ids of the grants this machine holds now. */
function activeGrantIds(configDir: string): Set<string> {
  const active: RestoredGrant[] = [];
  activeInProjects(configDir, active);
  activeInChats(configDir, active);
  for (const entry of loadAllowedPathEntries(configDir)) {
    const grant: RestoredGrant = {
      kind: "allowed-path",
      ownerType: "app",
      ownerId: "",
      path: entry.pathPrefix,
      access: entry.access,
      ...(entry.project ? { project: entry.project } : {})
    };
    // A folder remembered for writing covers reading it too.
    active.push(grant, { ...grant, access: "read" });
  }
  return new Set(active.map(restoredGrantId));
}

/**
 * Strip the staged tree and return the pending list this restore leaves: what
 * waited here already, what waited where the backup was made, and what was
 * just taken out.
 */
export async function withholdRestoredGrants(input: WithholdInput): Promise<RestoredGrant[]> {
  const sieve: Sieve = { active: activeGrantIds(input.configDir), taken: [] };
  await sieveIndex(sieve, input);
  await sieveManifests(sieve, input);
  sieveChatRows(sieve, input);
  await sieveChatFiles(sieve, input);
  sieveAllowedPaths(sieve, input);
  const waiting = [
    ...loadRestoredGrants(input.configDir),
    ...loadRestoredGrants(input.stageDir),
    ...sieve.taken
  ];
  const byId = new Map(waiting.map((grant) => [restoredGrantId(grant), grant]));
  return [...byId].filter(([id]) => !sieve.active.has(id)).map(([, grant]) => grant);
}

/**
 * The grants still awaiting confirmation. One that is active by now (the user
 * granted the folder themselves) is forgotten, so removing that folder later
 * does not leave it waiting to be turned on again.
 */
export function listPendingFolderGrants(configDir: string): PendingFolderGrant[] {
  const grants = loadRestoredGrants(configDir);
  if (grants.length === 0) return [];
  const active = activeGrantIds(configDir);
  const waiting = grants.filter((grant) => !active.has(restoredGrantId(grant)));
  if (waiting.length !== grants.length) saveRestoredGrants(configDir, waiting);
  return describeRestoredGrants(configDir, waiting);
}
