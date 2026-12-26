/**
 * Taking the folder grants out of a staged backup before any of it is applied:
 * a restore brings back what a project or chat says, not the access to folders
 * outside its own that nothing on this machine granted. What is taken out waits
 * in the pending list (`restored-grant-store.ts`).
 *
 * A grant already active here stays. A record the restore will not use (merge
 * keeps the local project, manifest or chat) adds nothing to the list.
 */

import { existsSync, readdirSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";

import {
  CHAT_PROJECT_FOLDERS_DIR,
  CHAT_PROJECT_INDEX_FILE,
  CHAT_PROJECT_MANIFEST,
  CHAT_PROJECTS_DIR
} from "../workspace/chat-session-layout.js";
import { isRecord } from "../utils/unknown-record.js";
import { collectChatGrants, sieveChats } from "./restored-grant-chats.js";
import { permissionGrantsHere, sievePermissions } from "./restored-grant-permissions.js";
import { sieveRecord, type Owner, type Sieve } from "./restored-grant-sieve.js";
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

export interface WithholdInput {
  configDir: string;
  stageDir: string;
  mode: "merge" | "replace";
  /** Staged files, posix paths below `stageDir`. */
  archived: string[];
  /** Chats this machine holds; a merge keeps them as they are. */
  localChatIds: ReadonlySet<string>;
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
  const root = ownRoot(configDir, type, entry);
  return { type, id: String(entry.id), roots: [root], base: root };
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
    const root = path.dirname(fileIn(input.configDir, relativePosix));
    const owner: Owner = { type, id, roots: [root], base: root };
    const lands = input.mode === "replace" || !existsSync(fileIn(input.configDir, relativePosix));
    const result = sieveRecord(sieve, owner, manifest, lands);
    if (!result.changed) continue;
    const text = JSON.stringify(result.next, null, 2);
    await writeFile(fileIn(input.stageDir, relativePosix), text, "utf8");
  }
}

/** Every grant of one project or design folder record, whatever it points at. */
function collectRecord(sieve: Sieve, owner: Owner, entry: Record<string, unknown>): void {
  sieveRecord(sieve, { ...owner, roots: [] }, entry, true);
}

function activeInProjects(configDir: string, here: Sieve): void {
  const index = readJsonRecord(fileIn(configDir, INDEX_REL));
  for (const [key, type] of INDEX_LISTS) {
    const entries = index?.[key];
    for (const entry of Array.isArray(entries) ? entries : []) {
      if (!isRecord(entry) || typeof entry.id !== "string") continue;
      collectRecord(here, indexOwner(configDir, type, entry), entry);
    }
  }
  const base = path.join(configDir, CHAT_PROJECTS_DIR, CHAT_PROJECT_FOLDERS_DIR);
  if (!existsSync(base)) return;
  for (const folder of readdirSync(base)) {
    const manifest = readJsonRecord(path.join(base, folder, CHAT_PROJECT_MANIFEST));
    if (!manifest) continue;
    const id = typeof manifest.id === "string" ? manifest.id : folder;
    const owner: Owner = { type: "project", id, roots: [], base: path.join(base, folder) };
    collectRecord(here, owner, manifest);
  }
}

/** Ids of the grants this machine holds now. */
function activeGrantIds(configDir: string): Set<string> {
  const here: Sieve = { active: new Set(), taken: [...permissionGrantsHere(configDir)] };
  activeInProjects(configDir, here);
  collectChatGrants(configDir, here);
  return new Set(here.taken.map(restoredGrantId));
}

/**
 * Strip the staged tree. `waiting` is the pending list this restore leaves:
 * what waited here already, what waited where the backup was made, and what was
 * just taken out. `leftOut` are staged files that must not be applied.
 */
export async function withholdRestoredGrants(input: WithholdInput): Promise<{
  waiting: RestoredGrant[];
  leftOut: Set<string>;
  unreadableChats: number;
}> {
  const sieve: Sieve = { active: activeGrantIds(input.configDir), taken: [] };
  await sieveIndex(sieve, input);
  await sieveManifests(sieve, input);
  const chats = await sieveChats(sieve, input);
  await sievePermissions(sieve, input);
  const all = [
    ...loadRestoredGrants(input.configDir),
    ...loadRestoredGrants(input.stageDir),
    ...sieve.taken
  ];
  const byId = new Map(all.map((grant) => [restoredGrantId(grant), grant]));
  return {
    waiting: [...byId].filter(([id]) => !sieve.active.has(id)).map(([, grant]) => grant),
    leftOut: chats.leftOut,
    unreadableChats: chats.unreadable
  };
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
