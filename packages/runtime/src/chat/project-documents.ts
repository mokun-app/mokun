/**
 * Project documents: the files a chat project keeps "in context" — listed by
 * name in every chat's project summary, indexed for project knowledge search
 * and read-only for the agent's tools (the write plane refuses them). The
 * project manifest (`.mokun-chat-project.json` `documents[]`) is their one
 * record, written here and by the host's project admin.
 *
 * A project file (a `library/<entry>/<file>` of the project) is marked In
 * context by a row carrying its `ref`; nothing is copied. `storedPath` holds the
 * same ref, so a reader that only knows the older rows (a copy under
 * `documents/`, still listed and read as before) resolves it too — only `ref`
 * says the file is the library's and must never be deleted with its row.
 */

import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { writeFileAtomic } from "../utils/atomic-write.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";
import {
  CHAT_LIBRARY_DIR,
  CHAT_PROJECT_MANIFEST,
  chatProjectLibraryRoot
} from "../workspace/chat-session-layout.js";

/**
 * Most documents one project keeps in context (the project admin's asset cap).
 * @provenance cap
 */
export const MAX_PROJECT_DOCUMENTS = 50;

/**
 * Largest file marked In context or attached as a document.
 * @provenance cap
 */
export const MAX_PROJECT_DOCUMENT_BYTES = 25 * 1024 * 1024;

/** One manifest row: an older copy (`storedPath` under `documents/`) or a library file (`ref`). */
export interface ProjectDocumentRow {
  id: string;
  name: string;
  storedPath: string;
  /** Library files: `library/<entry>/<file>`, the same as `storedPath`. */
  ref?: string;
  originalPath?: string;
  createdAt: number;
  sizeBytes?: number;
}

export type SetInContextResult =
  { success: true; inContext: boolean; changed: boolean } | { success: false; error: string };

function manifestPath(projectRoot: string): string {
  return path.join(path.resolve(projectRoot), CHAT_PROJECT_MANIFEST);
}

/** The manifest; empty when there is none, null when there is one that cannot be read. */
function readManifest(projectRoot: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(manifestPath(projectRoot), "utf8"));
    return isRecord(parsed) ? parsed : null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    noteSuppressedError("project-documents.read", error, "probe");
    return null;
  }
}

/** The manifest's document rows; empty when the folder is no chat project or lists none. */
export function readProjectDocuments(projectRoot: string): Array<Record<string, unknown>> {
  const documents = readManifest(projectRoot)?.documents;
  return Array.isArray(documents) ? documents.filter(isRecord) : [];
}

function writeProjectDocuments(projectRoot: string, documents: readonly unknown[]): void {
  const manifest = readManifest(projectRoot);
  // Writing over it would drop the project's id and settings.
  if (!manifest) throw new Error("the project record cannot be read");
  writeFileAtomic(manifestPath(projectRoot), JSON.stringify({ ...manifest, documents }, null, 2));
}

/** `ref` as segments when it names a file below a library entry (`library/<entry>/<file…>`), else null. */
export function libraryFileSegments(ref: unknown): string[] | null {
  if (typeof ref !== "string") return null;
  const segments = ref.split("/");
  const clean = segments.every((segment) => segment && !segment.startsWith("."));
  return segments.length >= 3 && segments[0] === CHAT_LIBRARY_DIR && clean ? segments : null;
}

/**
 * The absolute file a library `ref` names when it is a regular file that really
 * sits inside the project's library (no link leaves it); null otherwise.
 */
export function resolveLibraryDocument(projectRoot: string, ref: unknown): string | null {
  const segments = libraryFileSegments(ref);
  if (!segments) return null;
  const libraryRoot = chatProjectLibraryRoot(projectRoot);
  const abs = path.join(path.resolve(projectRoot), ...segments);
  try {
    if (!fs.lstatSync(abs).isFile()) return null;
    const real = path.relative(fs.realpathSync(libraryRoot), fs.realpathSync(abs));
    return real && !real.startsWith("..") && !path.isAbsolute(real) ? abs : null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      noteSuppressedError("project-documents.resolve", error, "probe");
    }
    return null;
  }
}

/** The library refs the project keeps in context (rows whose file may be gone: `resolveLibraryDocument` says). */
export function inContextRefs(projectRoot: string): Set<string> {
  return new Set(
    readProjectDocuments(projectRoot).flatMap((row) =>
      typeof row.ref === "string" ? [row.ref] : []
    )
  );
}

/** Mark the project file `ref` In context, or take it out again. Idempotent; copies and deletes nothing. A project with no manifest yet (the shared chat space) gets one holding its documents. */
export function setFileInContext(
  projectRoot: string,
  ref: string,
  inContext: boolean,
  displayName?: string
): SetInContextResult {
  if (!readManifest(projectRoot)) {
    return { success: false, error: "the project record cannot be read" };
  }
  const documents = readProjectDocuments(projectRoot);
  const present = documents.some((row) => row.ref === ref);
  if (!inContext) {
    if (!present) return { success: true, inContext: false, changed: false };
    writeProjectDocuments(
      projectRoot,
      documents.filter((row) => row.ref !== ref)
    );
    return { success: true, inContext: false, changed: true };
  }
  const abs = resolveLibraryDocument(projectRoot, ref);
  if (!abs) return { success: false, error: "that file is not in the project's files" };
  if (present) return { success: true, inContext: true, changed: false };
  const { size } = fs.statSync(abs);
  if (size > MAX_PROJECT_DOCUMENT_BYTES) return { success: false, error: "file too large" };
  if (documents.length >= MAX_PROJECT_DOCUMENTS) {
    return { success: false, error: `at most ${MAX_PROJECT_DOCUMENTS} documents` };
  }
  const row: ProjectDocumentRow = {
    id: randomBytes(6).toString("hex"),
    name: displayName?.trim() || path.basename(abs),
    storedPath: ref,
    ref,
    createdAt: Date.now() / 1000,
    sizeBytes: size
  };
  writeProjectDocuments(projectRoot, [...documents, row]);
  return { success: true, inContext: true, changed: true };
}

/** Drop the rows of library files below `prefix` (`library/<entry>/`): the entry was deleted. */
export function dropDocumentRefs(projectRoot: string, prefix: string): number {
  const documents = readProjectDocuments(projectRoot);
  const kept = documents.filter(
    (row) => !(typeof row.ref === "string" && row.ref.startsWith(prefix))
  );
  if (kept.length === documents.length) return 0;
  writeProjectDocuments(projectRoot, kept);
  return documents.length - kept.length;
}

/** The copies attached before files could be marked In context (`documents/…`) that still exist, as listing facts. */
export function storedDocumentFiles(
  projectRoot: string
): Array<{ path: string; absolutePath: string; size: number; modifiedAt: number }> {
  const root = path.resolve(projectRoot);
  return readProjectDocuments(root).flatMap((row) => {
    if (typeof row.ref === "string" || typeof row.storedPath !== "string") return [];
    const abs = path.isAbsolute(row.storedPath) ? row.storedPath : path.join(root, row.storedPath);
    try {
      const stat = fs.statSync(abs);
      if (!stat.isFile()) return [];
      const rel = path.relative(root, abs);
      return [
        {
          path: rel.startsWith("..") || path.isAbsolute(rel) ? abs : rel.split(path.sep).join("/"),
          absolutePath: abs,
          size: stat.size,
          modifiedAt: stat.mtimeMs
        }
      ];
    } catch (error) {
      noteSuppressedError("project-documents.stored", error, "probe");
      return [];
    }
  });
}
