import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { slugifyChatName } from "../chat/chat-project-context.js";
import { archiveRefusalOf, isArchivedProject } from "../chat/chat-project-archive.js";
import { SHARED_CHAT_PROJECT_ID } from "../workspace/chat-session-layout.js";
import {
  findChatProject,
  recoverChatProject,
  readChatProjectIndex,
  saveChatProject,
  saveChatProjectOrder
} from "../chat/chat-project-index.js";
import { isProjectFolderId, projectsRoot } from "../chat/chat-project-manifest.js";
import type { ProjectRecord, ProjectWorkingFolder } from "../chat/chat-project-types.js";
import { CHAT_PROJECT_MANIFEST } from "../workspace/chat-session-layout.js";
import { designFactProblem } from "../design/design-pack.js";
import { designSystemLibraryDir, readDesignCatalog } from "../design/design-system-library.js";
import {
  normalizeDesignProjectFact,
  type DesignProjectFact
} from "../tools/artifact/design-project.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import {
  withAppDefaultSystem,
  withNewDesign,
  withProjectSystem,
  withUpdatedDesign
} from "./design-folder-system.js";
import {
  isReorderable,
  orderedChatProjects,
  reorderedProjectIds
} from "../chat/chat-project-order.js";
import { sanitizeDocuments } from "../chat/chat-project-documents.js";
import { admitMemoryLinks } from "../chat/memory-links.js";
import { CHAT_PROJECT_INSTRUCTIONS_MAX_CHARS } from "../tools/definitions/chat-project-limits.js";

/**
 * Chat-project operations behind the IPC methods every client uses (Mac,
 * Tauri, iOS companion). Persistence — the single writer of the index and the
 * manifests — lives in `chat-project-index.ts`.
 */

export function uniqueProjectId(configDir: string, name: string): string {
  const base = slugifyChatName(name, "project");
  const existing = new Set(
    fs.existsSync(projectsRoot(configDir)) ? fs.readdirSync(projectsRoot(configDir)) : []
  );
  let id = `${base}-${randomBytes(3).toString("hex")}`;
  while (existing.has(id)) id = `${base}-${randomBytes(3).toString("hex")}`;
  return id;
}

export interface ChatProjectSummary {
  id: string;
  name: string;
  workspaceRoot: string;
  icon?: string;
  color?: string;
  pinned?: boolean;
  /**
   * Position in the listing (0-based): pinned projects first, then the user's own
   * order, then recency. Rows arrive in this order; a client that filters or
   * regroups rows sorts the subset by it.
   */
  order?: number;
  /** Archived (`chat-project-archive.ts`): listed only on request. */
  archived?: true;
  summary: string;
  documentCount: number;
  readOnlyPathCount: number;
  /** The folder every chat of the project may read and write (`chat-project-working-folder.ts`). */
  workingFolder?: ProjectWorkingFolder;
  /** The project's first message while it waits for delivery (`design-brief-delivery.ts`). */
  pendingBrief?: string;
  updatedAt: number;
  /** When a client last opened the project (ms epoch), absent until then. */
  lastViewedAt?: number;
  isSharedChatSpace: boolean;
  /**
   * Swift `WorkspaceInstructionFile.marker` — disk instruction basename wins,
   * else `"Instructions"` when standing project instructions are non-empty.
   */
  instructionMarker?: string;
  /** Design tab projects only. */
  design?: DesignProjectFact;
  /** Chat projects: the pack system id the project's `DESIGN.md` came from. */
  designSystem?: string;
  /** Chat projects: title of the library system copied into the project. */
  importedDesignSystem?: string;
}

/** Swift `WorkspaceInstructionFile.candidates` order (presentation only). */
const INSTRUCTION_FILE_CANDIDATES = ["AGENTS.md", "CLAUDE.md", ".cursorrules", "mokun.md"] as const;

function instructionFilePresentName(rootPath: string): string | undefined {
  if (!rootPath) return undefined;
  for (const name of INSTRUCTION_FILE_CANDIDATES) {
    try {
      if (
        fs.existsSync(path.join(rootPath, name)) &&
        fs.statSync(path.join(rootPath, name)).isFile()
      ) {
        return name;
      }
    } catch (error) {
      noteSuppressedError("chat-project-admin.instructionFilePresentName", error, "probe");
      continue;
    }
  }
  return undefined;
}

function instructionMarkerFor(record: ProjectRecord): string | undefined {
  const fromDisk = instructionFilePresentName(record.rootPath);
  if (fromDisk) return fromDisk;
  const standing = (record.instructions ?? "").trim();
  return standing.length > 0 ? "Instructions" : undefined;
}

/** The listing shape of one record (`listProjects` row). */
export function chatProjectSummary(record: ProjectRecord): ChatProjectSummary {
  const marker = instructionMarkerFor(record);
  return {
    id: record.id,
    name: record.name,
    workspaceRoot: record.rootPath,
    summary: record.summary ?? "",
    documentCount: Array.isArray(record.documents) ? record.documents.length : 0,
    readOnlyPathCount: Array.isArray(record.readOnlyPaths) ? record.readOnlyPaths.length : 0,
    ...(record.workingFolder ? { workingFolder: record.workingFolder } : {}),
    updatedAt: record.updatedAt ?? 0,
    ...(typeof record.lastViewedAt === "number" ? { lastViewedAt: record.lastViewedAt } : {}),
    isSharedChatSpace: record.id === SHARED_CHAT_PROJECT_ID,
    ...(record.icon ? { icon: record.icon } : {}),
    ...(record.color ? { color: record.color } : {}),
    ...(record.pinned ? { pinned: true } : {}),
    ...(isArchivedProject(record) ? { archived: true as const } : {}),
    ...(marker ? { instructionMarker: marker } : {}),
    ...(record.design ? { design: record.design } : {}),
    ...(!record.design && record.designSystem ? { designSystem: record.designSystem } : {}),
    ...(!record.design && record.importedDesignSystem
      ? { importedDesignSystem: record.importedDesignSystem }
      : {}),
    ...(record.pendingBrief?.trim() ? { pendingBrief: record.pendingBrief.trim() } : {})
  };
}

/** Catalog of chat projects for a client list: pinned first, then the user's order, then recent. */
export function listChatProjects(configDir: string): ChatProjectSummary[] {
  const index = readChatProjectIndex(configDir);
  const folderIds = new Set((index.designFolders ?? []).map((folder) => folder.id));
  return orderedChatProjects(index.projects, index.projectOrder).map((record, order) => {
    const summary = { ...chatProjectSummary(record), order };
    // A folder that is gone (lost manifest) leaves its designs loose, not orphaned.
    if (!summary.design?.folderId || folderIds.has(summary.design.folderId)) return summary;
    const { folderId: _gone, ...design } = summary.design;
    return { ...summary, design };
  });
}

/**
 * The user dragged projects into `ids` order. Returns the ids of the reorderable
 * projects (not design, not archived) in their new order.
 */
export function reorderChatProjects(configDir: string, ids: readonly string[]): string[] {
  const index = readChatProjectIndex(configDir);
  const order = reorderedProjectIds(index.projects, index.projectOrder, ids);
  saveChatProjectOrder(configDir, order);
  const placeable = new Set(index.projects.filter(isReorderable).map((p) => p.id));
  return order.filter((id) => placeable.has(id));
}

export function getChatProject(
  configDir: string,
  id: string
): {
  id: string;
  name: string;
  icon?: string;
  color?: string;
  instructions?: string;
  summary?: string;
  pinned?: boolean;
  memoryLinks?: string[];
  documents?: unknown[];
  readOnlyPaths?: unknown[];
  workingFolder?: ProjectWorkingFolder;
  design?: DesignProjectFact;
  designSystem?: string;
  importedDesignSystem?: string;
} | null {
  if (!isProjectFolderId(id)) return null;
  const record = findChatProject(configDir, id);
  const rootPath = record?.rootPath ?? path.join(projectsRoot(configDir), id);
  let manifest: ProjectRecord | null = record ?? null;
  if (!manifest) {
    try {
      manifest = JSON.parse(
        fs.readFileSync(path.join(rootPath, CHAT_PROJECT_MANIFEST), "utf-8")
      ) as ProjectRecord;
    } catch (error) {
      noteSuppressedError("chat-project-admin.getChatProject", error, "probe");
      return null;
    }
  }
  if (!manifest) return null;
  return {
    id: manifest.id,
    name: manifest.name,
    ...(manifest.icon ? { icon: manifest.icon } : {}),
    ...(manifest.color ? { color: manifest.color } : {}),
    ...(manifest.instructions ? { instructions: manifest.instructions } : {}),
    ...(manifest.summary ? { summary: manifest.summary } : {}),
    ...(manifest.pinned ? { pinned: true } : {}),
    ...(manifest.memoryLinks ? { memoryLinks: manifest.memoryLinks } : {}),
    ...(normalizeDesignProjectFact(manifest.design)
      ? { design: normalizeDesignProjectFact(manifest.design)! }
      : {}),
    ...(!manifest.design && manifest.designSystem ? { designSystem: manifest.designSystem } : {}),
    ...(!manifest.design && manifest.importedDesignSystem
      ? { importedDesignSystem: manifest.importedDesignSystem }
      : {}),
    documents: manifest.documents ?? [],
    readOnlyPaths: manifest.readOnlyPaths ?? [],
    // The index is the only source: a manifest read for a record the index lost names none.
    ...(record?.workingFolder ? { workingFolder: record.workingFolder } : {})
  };
}

/**
 * Validate a client's design fact against the staged pack. `undefined` = not
 * given, `null` = clear it. Throws with the reason on an unknown template or
 * design system so the client shows it instead of saving a dead reference.
 */
function acceptDesignFact(configDir: string, raw: unknown): DesignProjectFact | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  const normalized = normalizeDesignProjectFact(raw);
  if (!normalized) throw new Error("invalid design project: outputType is required");
  // Only applying a library system names an imported one (`applyDesignSystemChoice`);
  // only `openInDesign` / `openRepoInDesign` set where a design came from.
  const { importedDesignSystem: _clientClaim, origin: _originClaim, ...fact } = normalized;
  const problem = designFactProblem(fact, readDesignCatalog(designSystemLibraryDir(configDir)));
  if (problem) throw new Error(problem);
  return fact;
}

export function createChatProject(
  configDir: string,
  input: {
    name: string;
    icon?: string;
    color?: string;
    summary?: string;
    design?: unknown;
    brief?: string;
  }
): ChatProjectSummary {
  const accepted = acceptDesignFact(configDir, input.design);
  const name = input.name.trim() || "New Project";
  const id = uniqueProjectId(configDir, name);
  const rootPath = path.join(projectsRoot(configDir), id);
  const now = Date.now() / 1000; // seconds, matching the Swift store
  const base: ProjectRecord = {
    id,
    name,
    summary: input.summary?.trim() ?? "",
    instructions: null,
    pinned: null,
    icon: input.icon ?? null,
    color: input.color ?? null,
    rootPath,
    createdAt: now,
    updatedAt: now,
    documents: [],
    readOnlyPaths: [],
    ...(input.brief?.trim() ? { pendingBrief: input.brief.trim() } : {})
  };
  const record = accepted
    ? withNewDesign(configDir, base, accepted)
    : withAppDefaultSystem(configDir, base);
  saveChatProject(configDir, record);
  return chatProjectSummary(record);
}

const MAX_PROJECT_ASSETS = 50; // @provenance cap

/** Whitelist read-only path entries (never trust arbitrary client JSON). */
function sanitizeReadOnlyPaths(value: unknown): unknown[] {
  if (!Array.isArray(value)) return [];
  const out: unknown[] = [];
  for (const entry of value.slice(0, MAX_PROJECT_ASSETS)) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    if (typeof record.path !== "string" || record.path.length === 0) continue;
    // Every entry carries the identity the clients key rows on (id, createdAt).
    out.push({
      id: typeof record.id === "string" && record.id ? record.id : randomBytes(6).toString("hex"),
      label:
        typeof record.label === "string" ? record.label : path.basename(record.path) || record.path,
      path: record.path,
      enabled: typeof record.enabled === "boolean" ? record.enabled : true,
      ...(typeof record.isDirectory === "boolean" ? { isDirectory: record.isDirectory } : {}),
      createdAt: typeof record.createdAt === "number" ? record.createdAt : Date.now() / 1000
    });
  }
  return out;
}

export function updateChatProject(
  configDir: string,
  input: {
    id: string;
    name?: string;
    icon?: string | null;
    color?: string | null;
    instructions?: string;
    summary?: string;
    pinned?: boolean;
    /** Archive or restore the project; refused for the shared chat space and design projects. */
    archived?: boolean;
    memoryLinks?: string[];
    documents?: unknown[];
    readOnlyPaths?: unknown[];
    design?: unknown;
    /**
     * A chat project's design system (pack id or library id; `null` clears
     * it). Written into the project root, replacing its `DESIGN.md` and
     * `design-system/` — a hand-written `DESIGN.md` included. A design project
     * takes its system through `design`.
     */
    designSystem?: string | null;
  }
): ChatProjectSummary | null {
  if (!isProjectFolderId(input.id)) return null;
  const existing = findChatProject(configDir, input.id) ?? recoverChatProject(configDir, input.id);
  if (!existing) return null;
  const archiveRefusal = input.archived === undefined ? null : archiveRefusalOf(existing);
  if (archiveRefusal) throw new Error(archiveRefusal);
  const designed = withUpdatedDesign(
    configDir,
    existing,
    acceptDesignFact(configDir, input.design)
  );
  const systemed =
    input.designSystem === undefined
      ? designed
      : withProjectSystem(configDir, designed, input.designSystem);
  const record: ProjectRecord = {
    ...systemed,
    ...(input.name !== undefined ? { name: input.name.trim() || existing.name } : {}),
    ...(input.icon !== undefined ? { icon: input.icon } : {}),
    ...(input.color !== undefined ? { color: input.color } : {}),
    ...(input.instructions !== undefined
      ? {
          instructions:
            input.instructions.trim().slice(0, CHAT_PROJECT_INSTRUCTIONS_MAX_CHARS) || null
        }
      : {}),
    ...(input.summary !== undefined ? { summary: input.summary.trim().slice(0, 4000) } : {}),
    ...(input.pinned !== undefined ? { pinned: input.pinned } : {}),
    ...(input.archived !== undefined
      ? { archivedAt: input.archived ? (existing.archivedAt ?? Date.now() / 1000) : null }
      : {}),
    ...(input.memoryLinks !== undefined
      ? { memoryLinks: admitMemoryLinks(configDir, systemed, input.memoryLinks) }
      : {}),
    ...(input.documents !== undefined ? { documents: sanitizeDocuments(input.documents) } : {}),
    ...(input.readOnlyPaths !== undefined
      ? { readOnlyPaths: sanitizeReadOnlyPaths(input.readOnlyPaths) }
      : {}),
    updatedAt: Date.now() / 1000
  };
  saveChatProject(configDir, record);
  return chatProjectSummary(record);
}

/**
 * The read-only path list with `sourcePath` appended. The client supplies a
 * path from the native picker grant (same trust model as session
 * `attachDocument`); files and directories are both allowed. De-dupes by
 * path; bounded by the shared asset cap. `entries` is absent when nothing
 * changes (an error, or a path already listed).
 */
export function withReadOnlyPath(
  existingEntries: unknown,
  sourcePath: string,
  label?: string
): { success: boolean; path?: string; entries?: unknown[]; error?: string } {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(sourcePath);
  } catch {
    return { success: false, error: "path not found" };
  }
  const existing: unknown[] = Array.isArray(existingEntries) ? existingEntries : [];
  if (existing.length >= MAX_PROJECT_ASSETS) {
    return { success: false, error: "read-only path list is full" };
  }
  const entry = sanitizeReadOnlyPaths([
    {
      path: sourcePath,
      ...(label ? { label } : {}),
      isDirectory: stat.isDirectory()
    }
  ])[0];
  if (
    !entry ||
    typeof entry !== "object" ||
    typeof (entry as { path?: unknown }).path !== "string"
  ) {
    return { success: false, error: "invalid path" };
  }
  const resolvedPath = (entry as { path: string }).path;
  const duplicate = existing.some(
    (item) => item && typeof item === "object" && (item as { path?: unknown }).path === resolvedPath
  );
  if (duplicate) return { success: true, path: resolvedPath };
  return { success: true, path: resolvedPath, entries: [...existing, entry] };
}

/** Drop one read-only path entry from a project's manifest. */
export function removeChatProjectReadOnlyPath(
  configDir: string,
  id: string,
  entryPath: string
): { success: boolean; error?: string } {
  const record = findChatProject(configDir, id);
  if (!record) return { success: false, error: "project not found" };
  const entries = Array.isArray(record.readOnlyPaths) ? record.readOnlyPaths : [];
  const next = entries.filter(
    (entry) =>
      !(entry && typeof entry === "object" && (entry as { path?: unknown }).path === entryPath)
  );
  if (next.length === entries.length) return { success: false, error: "path not listed" };
  saveChatProject(configDir, { ...record, readOnlyPaths: next, updatedAt: Date.now() / 1000 });
  return { success: true };
}

/** Append a read-only context path to a project's manifest (`withReadOnlyPath`). */
export function attachChatProjectReadOnlyPath(
  configDir: string,
  id: string,
  sourcePath: string,
  label?: string
): { success: boolean; path?: string; error?: string } {
  const record = findChatProject(configDir, id);
  if (!record) return { success: false, error: "project not found" };
  const { entries, ...result } = withReadOnlyPath(record.readOnlyPaths, sourcePath, label);
  if (entries) {
    saveChatProject(configDir, { ...record, readOnlyPaths: entries, updatedAt: Date.now() / 1000 });
  }
  return result;
}
