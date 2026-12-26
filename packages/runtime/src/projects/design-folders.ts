import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { normalizeDesignProjectFact } from "../tools/artifact/design-project.js";

import { withReadOnlyPath } from "./chat-project-read-only-paths.js";
import { slugifyChatName } from "../chat/chat-name-slug.js";
import {
  findChatProject,
  readChatProjectIndex,
  saveChatProject
} from "../chat/chat-project-index.js";
import { isProjectFolderId } from "../chat/chat-project-manifest.js";
import type { DesignFolderRecord } from "../chat/chat-project-types.js";
import {
  findDesignFolder,
  readDesignFolders,
  removeDesignFolderFromIndex,
  saveDesignFolder
} from "../chat/design-folder-index.js";
import { designFoldersRoot } from "../chat/design-folder-manifest.js";
import { saveFolderWithSystem, withInheritedSystem } from "./design-folder-system.js";
import { designSystemProblem } from "./design-system-choice.js";

/**
 * Design folders (UI: "Project"): the operations behind `createDesignFolder`,
 * `updateDesignFolder`, `deleteDesignFolder`, `moveDesignToFolder` and
 * `attachDesignFolderReadOnlyPath`. Records persist through
 * `chat-project-index.ts`; the design system a folder passes on to its
 * designs is `design-folder-system.ts`. A design's membership is its
 * `design.folderId`; deleting a folder never deletes a design.
 */

export interface DesignFolderSummary {
  id: string;
  name: string;
  icon?: string;
  color?: string;
  pinned?: boolean;
  createdAt: number;
  updatedAt: number;
  rootPath: string;
  /** Pack design-system id the folder passes on. */
  designSystem?: string;
  /** Title of a library design system the folder passes on. */
  importedDesignSystem?: string;
  readOnlyPathCount: number;
  documentCount: number;
}

/**
 * The outcome of one folder operation. `affectedDesignIds` are the designs
 * whose project context must rebuild (their system or sources changed); the
 * IPC layer consumes it and never puts it on the wire.
 */
export interface DesignFolderResult {
  success: boolean;
  folder?: DesignFolderSummary;
  error?: string;
  affectedDesignIds: string[];
}

export function designFolderSummary(record: DesignFolderRecord): DesignFolderSummary {
  return {
    id: record.id,
    name: record.name,
    ...(record.icon ? { icon: record.icon } : {}),
    ...(record.color ? { color: record.color } : {}),
    ...(record.pinned ? { pinned: true } : {}),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    rootPath: record.rootPath,
    ...(record.designSystem ? { designSystem: record.designSystem } : {}),
    ...(record.importedDesignSystem ? { importedDesignSystem: record.importedDesignSystem } : {}),
    readOnlyPathCount: record.readOnlyPaths.length,
    documentCount: record.documents.length
  };
}

/** Pinned first, then most recently changed (the order project listings use). */
export function listDesignFolders(configDir: string): DesignFolderSummary[] {
  return [...readDesignFolders(configDir)]
    .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updatedAt - a.updatedAt)
    .map(designFolderSummary);
}

/** Ids of the designs that belong to `folderId`. */
export function designFolderMemberIds(configDir: string, folderId: string): string[] {
  return readChatProjectIndex(configDir)
    .projects.filter((project) => normalizeDesignProjectFact(project.design)?.folderId === folderId)
    .map((project) => project.id);
}

function failure(error: string): DesignFolderResult {
  return { success: false, error, affectedDesignIds: [] };
}

function uniqueFolderId(configDir: string, name: string): string {
  const base = slugifyChatName(name, "project");
  const root = designFoldersRoot(configDir);
  const taken = new Set(fs.existsSync(root) ? fs.readdirSync(root) : []);
  let id = `${base}-${randomBytes(3).toString("hex")}`;
  while (taken.has(id)) id = `${base}-${randomBytes(3).toString("hex")}`;
  return id;
}

export function createDesignFolder(
  configDir: string,
  input: { name: string; icon?: string; color?: string; designSystem?: string }
): DesignFolderResult {
  const problem = input.designSystem ? designSystemProblem(configDir, input.designSystem) : null;
  if (problem) return failure(problem);
  const name = input.name.trim() || "New project";
  const id = uniqueFolderId(configDir, name);
  const now = Date.now() / 1000; // seconds, like project records
  const record: DesignFolderRecord = {
    id,
    name,
    icon: input.icon ?? null,
    color: input.color ?? null,
    rootPath: path.join(designFoldersRoot(configDir), id),
    createdAt: now,
    updatedAt: now,
    documents: [],
    readOnlyPaths: []
  };
  if (!input.designSystem) {
    saveDesignFolder(configDir, record);
    return { success: true, folder: designFolderSummary(record), affectedDesignIds: [] };
  }
  const { folder } = saveFolderWithSystem(configDir, record, input.designSystem);
  return { success: true, folder: designFolderSummary(folder), affectedDesignIds: [] };
}

export function updateDesignFolder(
  configDir: string,
  input: {
    id: string;
    name?: string;
    icon?: string | null;
    color?: string | null;
    pinned?: boolean;
    /** `null` clears the folder's system (designs keep the copies they have). */
    designSystem?: string | null;
  }
): DesignFolderResult {
  const existing = isProjectFolderId(input.id) ? findDesignFolder(configDir, input.id) : undefined;
  if (!existing) return failure("design folder not found");
  const problem = input.designSystem ? designSystemProblem(configDir, input.designSystem) : null;
  if (problem) return failure(problem);
  const edited: DesignFolderRecord = {
    ...existing,
    ...(input.name !== undefined ? { name: input.name.trim() || existing.name } : {}),
    ...(input.icon !== undefined ? { icon: input.icon } : {}),
    ...(input.color !== undefined ? { color: input.color } : {}),
    ...(input.pinned !== undefined ? { pinned: input.pinned } : {}),
    updatedAt: Date.now() / 1000
  };
  const next = input.designSystem;
  const changed =
    next !== undefined &&
    (next === null
      ? Boolean(existing.designSystem || existing.importedDesignSystem)
      : next !== existing.designSystem);
  if (!changed) {
    saveDesignFolder(configDir, edited);
    return { success: true, folder: designFolderSummary(edited), affectedDesignIds: [] };
  }
  const { folder, changedDesignIds } = saveFolderWithSystem(configDir, edited, next ?? null);
  return {
    success: true,
    folder: designFolderSummary(folder),
    affectedDesignIds: changedDesignIds
  };
}

/** Members become loose designs (their data stays), then the folder and its directory go. */
export function deleteDesignFolder(configDir: string, id: string): DesignFolderResult {
  const folder = isProjectFolderId(id) ? findDesignFolder(configDir, id) : undefined;
  if (!folder) return failure("design folder not found");
  const memberIds = designFolderMemberIds(configDir, id);
  for (const memberId of memberIds) {
    const member = findChatProject(configDir, memberId);
    const fact = normalizeDesignProjectFact(member?.design);
    if (!member || !fact) continue;
    const { folderId: _left, ...loose } = fact;
    saveChatProject(configDir, { ...member, design: loose });
  }
  removeDesignFolderFromIndex(configDir, id);
  fs.rmSync(folder.rootPath, { recursive: true, force: true });
  return { success: true, affectedDesignIds: memberIds };
}

/**
 * Put a design into a folder (`null`: make it loose). Joining a folder that
 * has a system gives the design that system unless the user chose its own.
 */
export function moveDesignToFolder(
  configDir: string,
  input: { id: string; folderId: string | null }
): { success: boolean; error?: string } {
  const design = isProjectFolderId(input.id) ? findChatProject(configDir, input.id) : undefined;
  const fact = normalizeDesignProjectFact(design?.design);
  if (!design || !fact) return { success: false, error: "design not found" };
  const folder = input.folderId === null ? undefined : findDesignFolder(configDir, input.folderId);
  if (input.folderId !== null && !folder)
    return { success: false, error: "design folder not found" };
  const { folderId: _was, ...rest } = fact;
  const moved = { ...design, design: folder ? { ...rest, folderId: folder.id } : rest };
  saveChatProject(
    configDir,
    folder && fact.ownDesignSystem !== true ? withInheritedSystem(folder, moved) : moved
  );
  return { success: true };
}

/** Add a read-only source every design of the folder reads (`withReadOnlyPath`). */
export function attachDesignFolderReadOnlyPath(
  configDir: string,
  id: string,
  sourcePath: string,
  label?: string
): { success: boolean; path?: string; error?: string; affectedDesignIds: string[] } {
  const folder = isProjectFolderId(id) ? findDesignFolder(configDir, id) : undefined;
  if (!folder) return { success: false, error: "design folder not found", affectedDesignIds: [] };
  const { entries, ...result } = withReadOnlyPath(folder.readOnlyPaths, sourcePath, label);
  if (!entries) return { ...result, affectedDesignIds: [] };
  saveDesignFolder(configDir, {
    ...folder,
    readOnlyPaths: entries,
    updatedAt: Date.now() / 1000
  });
  return { ...result, affectedDesignIds: designFolderMemberIds(configDir, id) };
}
