import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  CHAT_PROJECT_FOLDERS_DIR,
  CHAT_PROJECT_INDEX_FILE,
  CHAT_PROJECT_INDEX_SCHEMA_VERSION,
  CHAT_PROJECTS_DIR,
  SHARED_CHAT_PROJECT_ID,
  SHARED_CHAT_SUMMARY
} from "../workspace/chat-session-layout.js";
import {
  isProjectFolderId,
  nowSeconds,
  projectsRoot,
  recordFromManifest,
  scanManifests,
  withManifest,
  writeAtomic,
  writeManifest
} from "./chat-project-manifest.js";
import type { ChatProjectIndex, DesignFolderRecord, ProjectRecord } from "./chat-project-types.js";
import { atFolderRoot, isDesignFolderRecord, scanDesignFolders } from "./design-folder-manifest.js";
import { canonicalizePath } from "../utils/canonical-path.js";

export type {
  ChatProjectIndex,
  DesignFolderRecord,
  ProjectRecord,
  ProjectWorkingFolder
} from "./chat-project-types.js";
export { isProjectFolderId, projectsRoot, writeManifest } from "./chat-project-manifest.js";

/**
 * The one writer of `Chat Projects/index.json` and the per-project
 * `.mokun-chat-project.json` manifests. Every client (Mac, Tauri, iOS
 * companion) mutates chat projects through the IPC methods backed by
 * `chat-project-admin.ts`, which persists through this module. Clients keep
 * their active project locally; `activeProjectId` in the index is legacy and
 * only preserved.
 *
 * Agent tools (`save_project_document`, `update_project_instructions`) edit
 * only the manifest, so the manifest is authoritative for `instructions` and
 * `documents` and is folded over the index record on every read.
 *
 * Design folders (`designFolders`) live in the same index; each keeps its own
 * manifest in its folder root, so a rebuild recovers them like projects.
 */

export { SHARED_CHAT_PROJECT_ID };

export function chatWorkspaceDir(configDir: string): string {
  return path.join(configDir, "Chat Workspace");
}

function indexPath(configDir: string): string {
  return path.join(configDir, CHAT_PROJECTS_DIR, CHAT_PROJECT_INDEX_FILE);
}

function withFolders(index: ChatProjectIndex, folders: DesignFolderRecord[]): ChatProjectIndex {
  return folders.length > 0 ? { ...index, designFolders: folders } : index;
}

type ParsedIndex =
  { kind: "missing" } | { kind: "corrupt" } | { kind: "ok"; index: ChatProjectIndex };

function parseIndex(configDir: string): ParsedIndex {
  let raw: string;
  try {
    raw = fs.readFileSync(indexPath(configDir), "utf-8");
  } catch {
    return { kind: "missing" };
  }
  let parsed: ChatProjectIndex;
  try {
    parsed = JSON.parse(raw) as ChatProjectIndex;
  } catch {
    return { kind: "corrupt" };
  }
  if (!parsed || !Array.isArray(parsed.projects)) return { kind: "corrupt" };
  const { designFolders, ...rest } = parsed;
  const folders = Array.isArray(designFolders)
    ? designFolders.filter(isDesignFolderRecord).map((f) => atFolderRoot(configDir, f))
    : [];
  return {
    kind: "ok",
    index: {
      ...rest,
      projects: parsed.projects.map(withManifest),
      ...(folders.length > 0 ? { designFolders: folders } : {})
    }
  };
}

/** Read-only view. A missing or corrupt index reads as empty and is never rewritten here. */
export function readChatProjectIndex(configDir: string): ChatProjectIndex {
  const parsed = parseIndex(configDir);
  return parsed.kind === "ok" ? parsed.index : { projects: [] };
}

/**
 * The index as stored, `null` when it is missing or unreadable — for callers
 * that act destructively on the absence of a project and must not read
 * `readChatProjectIndex`' empty fallback as "no projects".
 */
export function readStoredChatProjectIndex(configDir: string): ChatProjectIndex | null {
  const parsed = parseIndex(configDir);
  return parsed.kind === "ok" ? parsed.index : null;
}

/**
 * The index a mutation starts from. A corrupt index is moved aside (bytes
 * preserved) and rebuilt from the manifests — never silently replaced by the
 * one record being written.
 */
export function readIndexForWrite(configDir: string): ChatProjectIndex {
  const parsed = parseIndex(configDir);
  if (parsed.kind === "ok") return parsed.index;
  if (parsed.kind === "corrupt") {
    fs.renameSync(
      indexPath(configDir),
      `${indexPath(configDir)}.corrupt-${randomBytes(4).toString("hex")}`
    );
    return withFolders({ projects: scanManifests(configDir) }, scanDesignFolders(configDir));
  }
  return { projects: [] };
}

export function writeIndex(configDir: string, index: ChatProjectIndex): void {
  fs.mkdirSync(path.dirname(indexPath(configDir)), { recursive: true });
  const next: ChatProjectIndex = {
    ...index,
    schemaVersion: index.schemaVersion ?? CHAT_PROJECT_INDEX_SCHEMA_VERSION
  };
  writeAtomic(indexPath(configDir), JSON.stringify(next, null, 2));
}

/** Persist one record: manifest first, then the index (the commit point). */
export function saveChatProject(configDir: string, record: ProjectRecord): void {
  writeManifest(record);
  const index = readIndexForWrite(configDir);
  const i = index.projects.findIndex((p) => p.id === record.id);
  if (i >= 0) index.projects[i] = record;
  else {
    index.projects.unshift(record);
    // A new project leads its group, so it leads the manual order too.
    if (index.projectOrder && !record.design) {
      index.projectOrder = [record.id, ...index.projectOrder.filter((id) => id !== record.id)];
    }
  }
  writeIndex(configDir, ensureSharedChatSpace(configDir, withoutTombstone(index, record.id)));
}

/** Persist the user's project order. */
export function saveChatProjectOrder(configDir: string, order: string[]): void {
  const index = readIndexForWrite(configDir);
  writeIndex(configDir, ensureSharedChatSpace(configDir, { ...index, projectOrder: order }));
}

/**
 * A client opened the project: stamp `lastViewedAt` (ms epoch) in the index.
 * Viewing is not an edit — `updatedAt` and the manifest stay as they are.
 * Returns the stamped record, or `undefined` for an unknown id.
 */
export function markChatProjectViewed(
  configDir: string,
  id: string,
  now: number = Date.now()
): ProjectRecord | undefined {
  const index = readIndexForWrite(configDir);
  const i = index.projects.findIndex((p) => p.id === id);
  const record = index.projects[i];
  if (!record) return undefined;
  const next = { ...record, lastViewedAt: now };
  index.projects[i] = next;
  writeIndex(configDir, ensureSharedChatSpace(configDir, index));
  return next;
}

/**
 * A project known only by its folder's manifest (the index is lost or corrupt):
 * the next save writes it back into the index. Unknown ids and ids that are
 * not a folder name under `Projects/` find nothing.
 */
export function recoverChatProject(configDir: string, id: string): ProjectRecord | undefined {
  if (!isProjectFolderId(id)) return undefined;
  const record = recordFromManifest(path.join(projectsRoot(configDir), id));
  return record?.id === id ? record : undefined;
}

export function findChatProject(configDir: string, id: string): ProjectRecord | undefined {
  return readChatProjectIndex(configDir).projects.find((p) => p.id === id);
}

/** The working folder the index names for the project at `root` (a manifest never does). */
export function projectWorkingFolderPathOf(configDir: string, root: string): string | null {
  const resolved = path.resolve(root);
  const record = readChatProjectIndex(configDir).projects.find(
    (p) => path.resolve(p.rootPath) === resolved
  );
  return record?.workingFolder?.path ?? null;
}

const SHARED_CHAT_NAME = "Mokun Chat";

function sharedChatSpaceRecord(configDir: string): ProjectRecord {
  const now = nowSeconds();
  return {
    id: SHARED_CHAT_PROJECT_ID,
    name: SHARED_CHAT_NAME,
    summary: SHARED_CHAT_SUMMARY,
    instructions: null,
    pinned: null,
    rootPath: chatWorkspaceDir(configDir),
    createdAt: now,
    updatedAt: now,
    documents: [],
    readOnlyPaths: []
  };
}

/** The shared chat space always exists, under the app's name, and points at this install's Chat Workspace. */
export function ensureSharedChatSpace(
  configDir: string,
  index: ChatProjectIndex
): ChatProjectIndex {
  const localRoot = chatWorkspaceDir(configDir);
  fs.mkdirSync(localRoot, { recursive: true });
  const existing = index.projects.find((p) => p.id === SHARED_CHAT_PROJECT_ID);
  if (!existing) {
    return { ...index, projects: [...index.projects, sharedChatSpaceRecord(configDir)] };
  }
  if (existing.rootPath === localRoot && existing.name === SHARED_CHAT_NAME) return index;
  // An index restored from another Mac carries a foreign Chat Workspace path; the
  // name is the app's own and no client renames it.
  return {
    ...index,
    projects: index.projects.map((p) =>
      p.id === SHARED_CHAT_PROJECT_ID ? { ...p, name: SHARED_CHAT_NAME, rootPath: localRoot } : p
    )
  };
}

/** Startup: guarantee the shared chat space; writes only when something was missing. */
export function ensureChatProjectIndex(configDir: string): void {
  const index = readIndexForWrite(configDir);
  const ensured = ensureSharedChatSpace(configDir, index);
  if (ensured !== index || !fs.existsSync(indexPath(configDir))) writeIndex(configDir, ensured);
}

/**
 * Recovery: rebuild the index from the project and design-folder manifests. The shared
 * chat space has no folder under Projects/, so an existing entry is carried
 * over (else recreated). Returns the project count.
 */
export function rebuildChatProjectIndex(configDir: string): number {
  const previous = readChatProjectIndex(configDir);
  // Viewing never touches a manifest, so the index holds the newest stamp; the
  // working folder is a grant, so only a readable index can carry it over.
  const rebuilt = scanManifests(configDir).map((record) => {
    const before = previous.projects.find((p) => p.id === record.id);
    return {
      ...record,
      ...(typeof before?.lastViewedAt === "number" ? { lastViewedAt: before.lastViewedAt } : {}),
      ...(before?.workingFolder ? { workingFolder: before.workingFolder } : {})
    };
  });
  const shared = previous.projects.find((p) => p.id === SHARED_CHAT_PROJECT_ID);
  if (shared) rebuilt.push(shared);
  const index = ensureSharedChatSpace(
    configDir,
    withFolders(
      {
        ...(previous.activeProjectId !== undefined
          ? { activeProjectId: previous.activeProjectId }
          : {}),
        ...(previous.projectOrder ? { projectOrder: previous.projectOrder } : {}),
        projects: rebuilt
      },
      scanDesignFolders(configDir)
    )
  );
  writeIndex(configDir, index);
  return index.projects.length;
}

/**
 * Drop a deleted project from the index and from every other project's
 * memory links. Runs after `deleteChatProjectData` removed its data.
 */
export function removeChatProjectFromIndex(configDir: string, id: string): void {
  const index = readIndexForWrite(configDir);
  if (!index.projects.some((p) => p.id === id)) return;
  const projects = index.projects
    .filter((p) => p.id !== id)
    .map((p) => {
      if (!Array.isArray(p.memoryLinks) || !p.memoryLinks.includes(id)) return p;
      const retained = p.memoryLinks.filter((link) => link !== id);
      const next = {
        ...p,
        memoryLinks: retained.length > 0 ? retained : null,
        updatedAt: nowSeconds()
      };
      writeManifest(next);
      return next;
    });
  writeIndex(configDir, {
    ...index,
    activeProjectId: index.activeProjectId === id ? null : (index.activeProjectId ?? null),
    ...(index.projectOrder ? { projectOrder: index.projectOrder.filter((e) => e !== id) } : {}),
    projects,
    deletedProjectIds: [...new Set([...(index.deletedProjectIds ?? []), id])]
  });
}

function withoutTombstone(index: ChatProjectIndex, id: string): ChatProjectIndex {
  if (!index.deletedProjectIds?.includes(id)) return index;
  return { ...index, deletedProjectIds: index.deletedProjectIds.filter((d) => d !== id) };
}

/** Ids of the projects the index records as deleted. */
export function deletedChatProjectIds(configDir: string): ReadonlySet<string> {
  const ids = readChatProjectIndex(configDir).deletedProjectIds;
  return new Set(Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : []);
}

/** The project folder id `root` is (a direct child of `Projects/`), or null. Works for a folder that is gone. */
export function projectFolderIdOfRoot(configDir: string, root: string): string | null {
  const parent = canonicalizePath(path.dirname(path.resolve(root)));
  return parent === canonicalizePath(projectsRoot(configDir)) ? path.basename(root) : null;
}

/**
 * A project folder no project owns: it is gone from disk and the index holds
 * no project for it. Chats stored there belong to no project.
 */
export function isOrphanProjectRoot(configDir: string, root: string): boolean {
  if (projectFolderIdOfRoot(configDir, root) === null) return false;
  if (fs.existsSync(root)) return false;
  const target = canonicalizePath(root);
  return !readChatProjectIndex(configDir).projects.some(
    (p) => canonicalizePath(p.rootPath) === target
  );
}

/**
 * `root` as a chat project's folder (`<configDir>/Chat Projects/Projects/…`),
 * or undefined. The one check for what a client or a chat may name as "its
 * project": the MCP workspace, the project settings.
 */
export function managedChatProjectRoot(
  configDir: string,
  root: string | undefined
): string | undefined {
  if (typeof root !== "string" || root.length === 0) return undefined;
  const base = path.resolve(configDir, CHAT_PROJECTS_DIR, CHAT_PROJECT_FOLDERS_DIR);
  const resolved = path.resolve(root);
  return resolved.startsWith(base + path.sep) ? resolved : undefined;
}
