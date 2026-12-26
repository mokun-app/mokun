/**
 * A chat project's manifest and what it reads from disk: documents and
 * read-only paths, as grants and as knowledge sources.
 */

import fs from "node:fs";
import path from "node:path";

import {
  CHAT_PROJECT_MANIFEST,
  chatProjectDocumentsRoot
} from "../workspace/chat-session-layout.js";
import {
  type DesignProjectFact,
  normalizeDesignProjectFact
} from "../tools/artifact/design-project.js";
import type { InContextFile } from "../tools/sandbox-roots.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import type { ProjectKnowledgeSource } from "../project-knowledge/project-knowledge-types.js";
import { resolveLibraryDocument } from "./project-documents.js";
import { findDesignFolder } from "./design-folder-index.js";

export type ChatProjectDocument = {
  id?: string;
  name?: string;
  storedPath?: string;
  /** A project file marked In context (`library/<entry>/<file>`); the file is the library's, never a copy. */
  ref?: string;
  originalPath?: string;
  createdAt?: number;
  sizeBytes?: number;
};

export type ChatProjectReadOnlyPath = {
  id?: string;
  label?: string;
  path?: string;
  enabled?: boolean;
  isDirectory?: boolean;
};

type ChatProjectManifest = {
  id?: string;
  name?: string;
  summary?: string;
  /** Multi-paragraph user-authored behavioral instructions for this project. */
  instructions?: string;
  pinned?: boolean;
  /** Chosen Phosphor icon id (e.g. "rocket-launch") — the Mac writes the whole project into the manifest. */
  icon?: string;
  /** Chosen palette color id (e.g. "teal"). */
  color?: string;
  documents?: ChatProjectDocument[];
  readOnlyPaths?: ChatProjectReadOnlyPath[];
  /**
   * Other chat-project IDs whose memories may be *read* (not written) while
   * this project is active. Flat, explicit links only.
   */
  memoryLinks?: string[];
  /** Design tab projects only (`normalizeDesignProjectFact` reads it). */
  design?: unknown;
};

export function loadChatProjectManifest(workspaceRoot: string): ChatProjectManifest | null {
  const manifestPath = path.join(workspaceRoot, CHAT_PROJECT_MANIFEST);
  try {
    if (!fs.existsSync(manifestPath)) return null;
    return JSON.parse(fs.readFileSync(manifestPath, "utf8")) as ChatProjectManifest;
  } catch (error) {
    noteSuppressedError("chat-project-context.loadChatProjectManifest", error, "probe");
    return null;
  }
}

/**
 * The sources a design reads through its design folder: the folder's read-only
 * paths and documents, folded into the design's own so one place builds the
 * grants, the knowledge sources and the summary tail.
 */
function folderSources(
  design: DesignProjectFact | null,
  configDir: string | undefined
): {
  documents: ChatProjectDocument[];
  readOnlyPaths: ChatProjectReadOnlyPath[];
  documentsRoot?: string;
} {
  const folder =
    design?.folderId && configDir ? findDesignFolder(configDir, design.folderId) : undefined;
  if (!folder) return { documents: [], readOnlyPaths: [] };
  const documents = (folder.documents as ChatProjectDocument[]).flatMap((doc) =>
    doc.storedPath
      ? [
          {
            ...doc,
            storedPath: path.isAbsolute(doc.storedPath)
              ? doc.storedPath
              : path.join(folder.rootPath, doc.storedPath)
          }
        ]
      : []
  );
  return {
    documents,
    readOnlyPaths: folder.readOnlyPaths as ChatProjectReadOnlyPath[],
    ...(documents.length > 0 ? { documentsRoot: chatProjectDocumentsRoot(folder.rootPath) } : {})
  };
}

/**
 * The file a document row names: a project file marked In context resolves
 * inside the library (undefined once it is gone or a link leaves it), an older
 * copy by its stored path (absolute, or relative to the project).
 */
function documentFilePath(
  workspaceRoot: string,
  document: ChatProjectDocument
): string | undefined {
  if (document.ref) return resolveLibraryDocument(workspaceRoot, document.ref) ?? undefined;
  if (!document.storedPath) return undefined;
  return path.isAbsolute(document.storedPath)
    ? document.storedPath
    : path.join(workspaceRoot, document.storedPath);
}

/** One line per document: name, size and place — the text itself is read on demand, never inlined into the head. */
export function projectDocumentLine(workspaceRoot: string, doc: ChatProjectDocument): string {
  const stored = documentFilePath(workspaceRoot, doc);
  let size = "";
  try {
    if (stored) size = `, ${Math.max(1, Math.round(fs.statSync(stored).size / 1024))} KB`;
  } catch (error) {
    noteSuppressedError("chat-project-context.projectDocumentLine", error, "probe");
  }
  return `- ${doc.name ?? path.basename(stored ?? "")} (${stored ?? "(missing path)"}${size})`;
}

/**
 * What a chat project reads from disk: its documents and enabled read-only
 * paths (a design's folder folded in), as grants and as knowledge sources.
 * Sync and cheap — the one place that builds them, for the chat summary and
 * for the knowledge index's retained roots alike.
 */
export function chatProjectSources(workspaceRoot: string, configDir?: string) {
  const manifest = loadChatProjectManifest(workspaceRoot);
  const design = normalizeDesignProjectFact(manifest?.design);
  const folder = folderSources(design, configDir);
  // A marked file that is gone (deleted, moved back) is no document any more.
  const documents = [...(manifest?.documents ?? []), ...folder.documents].filter(
    (doc) => !doc.ref || documentFilePath(workspaceRoot, doc) !== undefined
  );
  const readOnlyPaths = [...(manifest?.readOnlyPaths ?? []), ...folder.readOnlyPaths]
    .filter(
      (entry) =>
        entry.enabled !== false && typeof entry.path === "string" && entry.path.trim().length > 0
    )
    .map((entry) => ({ ...entry, path: entry.path!.trim() }));
  // The session folder is the chat's workspace: project documents are read
  // through a grant like every other project context path.
  const documentsRoot = chatProjectDocumentsRoot(workspaceRoot);
  const readOnlyRoots = [
    ...((manifest?.documents ?? []).some((doc) => doc.storedPath && !doc.ref) &&
    fs.existsSync(documentsRoot)
      ? [documentsRoot]
      : []),
    ...(folder.documentsRoot && fs.existsSync(folder.documentsRoot) ? [folder.documentsRoot] : []),
    ...readOnlyPaths.map((entry) => entry.path).filter((p): p is string => !!p && fs.existsSync(p))
  ];
  const inContextFiles = documents.flatMap((doc): InContextFile[] => {
    const file = documentFilePath(workspaceRoot, doc);
    return file ? [{ path: file, name: doc.name ?? path.basename(file) }] : [];
  });
  const knowledgeSources: ProjectKnowledgeSource[] = [
    ...documents
      .map((doc): ProjectKnowledgeSource | null => {
        const absolutePath = documentFilePath(workspaceRoot, doc);
        if (!absolutePath) return null;
        return {
          path: absolutePath,
          label: doc.name ?? path.basename(absolutePath),
          kind: "document"
        };
      })
      .filter((source): source is ProjectKnowledgeSource => source !== null),
    ...readOnlyPaths.map((entry): ProjectKnowledgeSource => ({
      path: entry.path,
      label: entry.label?.trim() || path.basename(entry.path),
      kind: "read-only"
    }))
  ];
  return {
    manifest,
    design,
    documents,
    readOnlyPaths,
    readOnlyRoots,
    inContextFiles,
    knowledgeSources
  };
}
