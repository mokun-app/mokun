/**
 * Merging the chat project index of a backup into this machine's one: the
 * projects and design folders only the archive knows are added, everything the
 * local index already says wins.
 */
import path from "node:path";

import {
  CHAT_PROJECT_FOLDERS_DIR,
  CHAT_PROJECT_INDEX_FILE,
  CHAT_PROJECT_INDEX_READABLE_VERSIONS,
  CHAT_PROJECTS_DIR,
  isChatProjectIdentity
} from "../workspace/chat-session-layout.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";

export const PROJECT_INDEX_BACKUP_PATH = `${CHAT_PROJECTS_DIR}/${CHAT_PROJECT_INDEX_FILE}`;

interface ProjectIndex extends Record<string, unknown> {
  projects: unknown[];
}

export interface ProjectIndexMerge {
  text: string;
  /** An added project names folders or other projects its chats may reach. */
  grants: boolean;
}

export function readProjectIndex(text: string): ProjectIndex | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    noteSuppressedError("backup-project-index.readIndex", error, "probe");
    return null;
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.projects)) return null;
  const version = parsed.schemaVersion;
  if (version !== undefined && !CHAT_PROJECT_INDEX_READABLE_VERSIONS.includes(version as number)) {
    return null;
  }
  return parsed as ProjectIndex;
}

/** A managed project folder lies under this machine's data folder, wherever the archive's was. */
function onThisMachine(entry: { rootPath: string }, configDir: string): unknown {
  const parts = entry.rootPath.split(/[\\/]/);
  const [projects, folders, name] = parts.slice(-3);
  if (projects !== CHAT_PROJECTS_DIR || folders !== CHAT_PROJECT_FOLDERS_DIR || !name) return entry;
  if (name === "..") return entry;
  return { ...entry, rootPath: path.join(configDir, projects, folders, name) };
}

const idOf = (entry: unknown): string | undefined =>
  isRecord(entry) && typeof entry.id === "string" ? entry.id : undefined;

function missingFrom(local: unknown, archived: unknown): unknown[] {
  if (!Array.isArray(archived)) return [];
  const known = new Set((Array.isArray(local) ? local : []).map(idOf));
  return archived.filter((entry) => idOf(entry) !== undefined && !known.has(idOf(entry)));
}

const hasGrant = (entry: unknown): boolean =>
  isRecord(entry) &&
  [entry.workingFolder, entry.readOnlyPaths, entry.memoryLinks].some((value) =>
    Array.isArray(value) ? value.length > 0 : isRecord(value)
  );

/** Append the added ids in the archive's order; without a local order the archive's applies. */
function mergedOrder(local: unknown, archived: unknown, added: ReadonlySet<string>): unknown {
  if (!Array.isArray(archived)) return local;
  if (!Array.isArray(local)) return archived;
  const kept: unknown[] = local;
  const incoming: unknown[] = archived;
  return [...kept, ...incoming.filter((id) => added.has(id as string) && !kept.includes(id))];
}

/** The index to write, or null when the archive adds nothing (or either side cannot be read). */
export function mergeProjectIndex(
  localText: string,
  archivedText: string,
  configDir: string
): ProjectIndexMerge | null {
  const local = readProjectIndex(localText);
  const archived = readProjectIndex(archivedText);
  if (!local || !archived) return null;
  const projects = missingFrom(local.projects, archived.projects)
    .filter(isChatProjectIdentity)
    .map((entry) => onThisMachine(entry, configDir));
  const folders = missingFrom(local.designFolders, archived.designFolders);
  if (projects.length === 0 && folders.length === 0) return null;
  const added = new Set(projects.map((entry) => idOf(entry)!));
  const order = mergedOrder(local.projectOrder, archived.projectOrder, added);
  const next: Record<string, unknown> = {
    ...local,
    projects: [...local.projects, ...projects],
    ...(folders.length > 0
      ? {
          designFolders: [
            ...(Array.isArray(local.designFolders) ? (local.designFolders as unknown[]) : []),
            ...folders
          ]
        }
      : {}),
    ...(order !== undefined ? { projectOrder: order } : {}),
    // A project brought back is no longer a deleted one, or its chats count as orphans.
    ...(Array.isArray(local.deletedProjectIds)
      ? { deletedProjectIds: local.deletedProjectIds.filter((id) => !added.has(id as string)) }
      : {})
  };
  return { text: JSON.stringify(next, null, 2), grants: projects.some(hasGrant) };
}
