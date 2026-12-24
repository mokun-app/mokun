import fs from "node:fs";
import path from "node:path";

import {
  MAX_PROJECT_DOCUMENTS,
  MAX_PROJECT_DOCUMENT_BYTES,
  libraryFileSegments,
  setFileInContext,
  type ProjectDocumentRow
} from "./project-documents.js";
import { addProjectContextFile } from "./project-context-files.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";

import { findChatProject, saveChatProject } from "./chat-project-index.js";
import { type ProjectRecord } from "./chat-project-types.js";

/**
 * A chat project's documents (`chat-project-index.ts` keeps them in the
 * manifest, the one record): the project's files marked In context, and the
 * older copies attached to `documents/` before that (`@mokun/runtime`
 * `project-documents.ts`).
 */

export type ProjectDocumentEntry = ProjectDocumentRow & { originalPath: string };

/** Whitelist project document entries (never trust arbitrary client JSON). */
export function sanitizeDocuments(value: unknown): unknown[] {
  if (!Array.isArray(value)) return [];
  const out: unknown[] = [];
  for (const entry of value.slice(0, MAX_PROJECT_DOCUMENTS)) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    if (typeof record.storedPath !== "string" || record.storedPath.length === 0) continue;
    out.push({
      ...(typeof record.id === "string" ? { id: record.id } : {}),
      ...(typeof record.name === "string" ? { name: record.name } : {}),
      storedPath: record.storedPath,
      // A project file marked In context: a client that sends the list back must not turn it into a copy.
      ...(libraryFileSegments(record.ref) ? { ref: record.ref } : {}),
      ...(typeof record.originalPath === "string" ? { originalPath: record.originalPath } : {}),
      ...(typeof record.createdAt === "number" ? { createdAt: record.createdAt } : {}),
      ...(typeof record.sizeBytes === "number" ? { sizeBytes: record.sizeBytes } : {})
    });
  }
  return out;
}

/**
 * Add a user-picked file to the project as a document: it joins the project's
 * files (a new `library/<name>/` entry, as `addChatProjectLibraryFile` makes
 * one) and is marked In context. The client supplies a path from the native
 * picker grant (same trust model as session `attachDocument`). Bounded size.
 */
export function attachChatProjectDocument(
  configDir: string,
  id: string,
  sourcePath: string,
  filename?: string
): { success: boolean; document?: ProjectDocumentEntry; error?: string } {
  const record = findChatProject(configDir, id);
  if (!record) return { success: false, error: "project not found" };
  let stat: fs.Stats;
  try {
    stat = fs.statSync(sourcePath);
  } catch {
    return { success: false, error: "file not found" };
  }
  if (!stat.isFile()) return { success: false, error: "not a file" };
  if (stat.size > MAX_PROJECT_DOCUMENT_BYTES) return { success: false, error: "file too large" };
  const added = addProjectContextFile({
    projectRoot: record.rootPath,
    sourcePath,
    ...(filename ? { filename } : {})
  });
  if (!added.success) return added;
  return {
    success: true,
    document: {
      id: added.id,
      name: added.name,
      storedPath: added.ref,
      ref: added.ref,
      originalPath: sourcePath,
      createdAt: Date.now() / 1000,
      sizeBytes: added.sizeBytes
    }
  };
}

/** The folder an older copy is deleted from: the project's own `documents/`. */
const STORED_DOCUMENTS_DIR = "documents";

/**
 * The file `storedPath` names under `rootPath`'s `documents/`, only when no
 * component of it leaves that folder: the parent directory is resolved through
 * symlinks and must sit inside it, and the file itself must not be a link (the
 * manifest and the folder are writable by the agent). Undefined otherwise.
 */
function realpathContainedFile(rootPath: string, storedPath: string): string | undefined {
  try {
    const root = fs.realpathSync(path.join(rootPath, STORED_DOCUMENTS_DIR));
    const lexical = path.resolve(rootPath, storedPath);
    const parent = fs.realpathSync(path.dirname(lexical));
    if (parent !== root && !parent.startsWith(root + path.sep)) return undefined;
    const target = path.join(parent, path.basename(lexical));
    return fs.lstatSync(target).isFile() ? target : undefined;
  } catch (error) {
    noteSuppressedError("chat-project-documents.realpathContainedFile", error, "probe");
    return undefined;
  }
}

/**
 * Drop a document entry. A project file marked In context (its `ref`, passed as
 * `storedPath`) is only taken out of context; an older copy's stored file is
 * deleted best-effort (inside `documents/` only).
 */
export function removeChatProjectDocument(
  configDir: string,
  id: string,
  storedPath: string
): { success: boolean; error?: string; fileCleanupError?: string } {
  const record = findChatProject(configDir, id);
  if (!record) return { success: false, error: "project not found" };
  const documents = Array.isArray(record.documents) ? record.documents : [];
  const isRow = (entry: unknown): entry is { storedPath?: unknown; ref?: unknown } =>
    !!entry && typeof entry === "object";
  if (documents.some((entry) => isRow(entry) && entry.ref === storedPath)) {
    const result = setFileInContext(record.rootPath, storedPath, false);
    return result.success ? { success: true } : result;
  }
  const next: ProjectRecord = {
    ...record,
    documents: documents.filter((entry) => !(isRow(entry) && entry.storedPath === storedPath)),
    updatedAt: Date.now() / 1000
  };
  saveChatProject(configDir, next);
  const contained = realpathContainedFile(record.rootPath, storedPath);
  if (contained) {
    try {
      fs.rmSync(contained, { force: true });
    } catch (error) {
      // The manifest edit is the primary operation and already persisted; the
      // orphan file must be observable instead of silently swallowed.
      return {
        success: true,
        fileCleanupError: `stored document file could not be deleted: ${unknownErrorMessage(error)}`
      };
    }
  }
  return { success: true };
}
