/**
 * Chat-project assets (read-only paths + documents) as the project editor
 * needs them. Authority: runtime/CLI `chat-project-context.ts` /
 * `chat-project-admin.ts`. Read-only paths are external folders the runtime
 * mounts for knowledge; documents are stored excerpts. Tolerant readers drop
 * malformed rows; merge helpers keep edits pure and de-duplicated.
 */
import { isRecord } from "./is-record.js";

export interface ProjectReadOnlyPath {
  path?: string;
  grantId?: string;
  label?: string;
  isDirectory?: boolean;
}

export interface ProjectDocument {
  storedPath: string;
  name?: string;
  sizeBytes?: number;
}

export function readReadOnlyPaths(value: unknown): ProjectReadOnlyPath[] {
  if (!Array.isArray(value)) return [];
  const paths: ProjectReadOnlyPath[] = [];
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.path !== "string" || entry.path.length === 0) continue;
    paths.push({
      path: entry.path,
      ...(typeof entry.label === "string" ? { label: entry.label } : {}),
      ...(typeof entry.isDirectory === "boolean" ? { isDirectory: entry.isDirectory } : {})
    });
  }
  return paths;
}

export function readProjectDocuments(value: unknown): ProjectDocument[] {
  if (!Array.isArray(value)) return [];
  const documents: ProjectDocument[] = [];
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.storedPath !== "string" || entry.storedPath.length === 0) {
      continue;
    }
    documents.push({
      storedPath: entry.storedPath,
      ...(typeof entry.name === "string" ? { name: entry.name } : {}),
      ...(typeof entry.sizeBytes === "number" ? { sizeBytes: entry.sizeBytes } : {})
    });
  }
  return documents;
}

export function addReadOnlyPath(
  paths: readonly ProjectReadOnlyPath[],
  entry: ProjectReadOnlyPath
): ProjectReadOnlyPath[] {
  if (
    paths.some(
      (existing) =>
        (entry.grantId && existing.grantId === entry.grantId) ||
        (entry.path && existing.path === entry.path)
    )
  ) {
    return [...paths];
  }
  return [...paths, entry];
}

export function removeReadOnlyPath(
  paths: readonly ProjectReadOnlyPath[],
  path: string
): ProjectReadOnlyPath[] {
  return paths.filter((existing) => existing.path !== path);
}

export function removeProjectDocument(
  documents: readonly ProjectDocument[],
  storedPath: string
): ProjectDocument[] {
  return documents.filter((document) => document.storedPath !== storedPath);
}

export function documentDisplayName(document: ProjectDocument): string {
  if (document.name && document.name.length > 0) return document.name;
  const tail = document.storedPath.split("/").pop() ?? document.storedPath;
  return tail.length > 0 ? tail : document.storedPath;
}
