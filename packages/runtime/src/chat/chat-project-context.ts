import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  CHAT_PROJECT_MANIFEST,
  chatProjectDocumentsRoot,
  chatProjectLibraryRoot,
  chatSessionRoot
} from "../workspace/chat-session-layout.js";
import { chatWorkspaceSummaryHead } from "./chat-workspace-summary.js";
import type { ChatFolderFacts } from "../contracts/chat-folder-facts.js";
import {
  type DesignProjectFact,
  normalizeDesignProjectFact
} from "../tools/artifact/design-project.js";
import { foldLatinDiacritics } from "../utils/text-segmentation.js";
import type { InContextFile } from "../tools/sandbox-roots.js";
import { listKeptFiles } from "../workspace/chat-kept.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import type { ProjectKnowledgeSource } from "../project-knowledge/project-knowledge-types.js";
import { resolveLibraryDocument } from "./project-documents.js";
import { trimEnds, trimTrailing } from "../utils/char-trim.js";
import { canonicalizePath, hashWorkspace } from "../utils/canonical-path.js";
import { resolveMemoryLinks } from "./memory-links.js";
import { isOrphanProjectRoot } from "./chat-project-index.js";
import { findDesignFolder } from "./design-folder-index.js";

type ChatProjectDocument = {
  id?: string;
  name?: string;
  storedPath?: string;
  /** A project file marked In context (`library/<entry>/<file>`); the file is the library's, never a copy. */
  ref?: string;
  originalPath?: string;
  createdAt?: number;
  sizeBytes?: number;
};

type ChatProjectReadOnlyPath = {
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

export type ChatWorkspaceContext = {
  /** The chat project's root (holds `chats/<sessionId>/` and `library/`). */
  projectRoot: string;
  projectName: string;
  projectSummary?: string;
  /** The project documents and read-only paths, listed by name — session-independent. */
  tail: string[];
  readOnlyRoots: string[];
  /** The project documents' files: read-only for the agent wherever they sit (a library file is inside a write grant). */
  inContextFiles: InContextFile[];
  knowledgeSources: ProjectKnowledgeSource[];
  memoryWorkspaceHashes: string[];
  /** Provenance labels for linked-project workspace hashes. */
  memoryWorkspaceLabels: Record<string, string>;
  /** False for the generic "Mokun Chat" space — persistent memory is a real-project feature. */
  memoryEnabled: boolean;
  /** The project folder has a manifest; the generic chat space has none. */
  hasProjectManifest: boolean;
  linkedProjectNames: string[];
  design: DesignProjectFact | null;
};

/**
 * A folder directly under the user's home holds many unrelated projects
 * (Documents, Developer, Desktop, …, whatever the system language calls
 * them); a memory scope never widens to one.
 */
function isHomeLevelContainer(dir: string): boolean {
  return canonicalizePath(path.dirname(dir)) === canonicalizePath(os.homedir());
}

/**
 * Slug of a project / folder name in any script: Latin diacritics fold
 * ("Café" → "cafe"), letters, marks and digits of every script stay
 * ("東京 計画" → "東京-計画"), everything else becomes "-". ASCII names keep
 * their slugs; a Japanese name no longer collapses to "".
 */
export function slugifyChatName(input: string | undefined, fallback: string): string {
  const slug = trimTrailing(
    [
      ...trimEnds(
        foldLatinDiacritics((input ?? "").trim().normalize("NFC"))
          .toLowerCase()
          .replace(/['"]/g, "")
          .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-"),
        "-"
      )
    ]
      .slice(0, 54)
      .join(""),
    "-"
  );
  return slug || fallback;
}

/**
 * The generic "Mokun Chat" space (Swift project id "default-chat", stored at
 * <configDir>/Chat Workspace) is a scratch chat, not a real project — the
 * persistent-memory feature is disabled there. Real chat projects live under
 * Chat Projects/Projects/<name> with their own manifest id.
 */
export type ChatSessionClassification = {
  /** "chat" = generic Mokun Chat or a real chat project; "code" = a code-mode repo session. */
  kind: "chat" | "code";
  /**
   * Stable project id: "default-chat" for generic, the manifest id / folder slug for a chat
   * project, the workspace hash (`hashWorkspace`, the code runtime's lease key) for a repo.
   */
  projectId: string;
  /** Friendly project name: "Mokun Chat" for generic, else the manifest name / folder name (a repo's name for code). */
  projectName: string;
  /** Phosphor icon id from the manifest (undefined → client default). */
  icon?: string;
  /** Palette color id from the manifest (undefined → client default). */
  color?: string;
  /** Pinned projects sort to the top. */
  pinned?: boolean;
};

/**
 * Classify a session by its stored `workspaceRoot` for the iOS companion:
 * generic Mokun Chat + real chat projects under `Chat Projects/Projects/` are
 * "chat"; any other root is a "code" repo session (listed by name, never
 * opened from the phone here); no root is the generic chat (an unsaved chat has
 * none yet, a stored one always has). Resolves the friendly
 * project name from the manifest (the raw `basename` of "Chat Workspace" is
 * not "Mokun Chat").
 */
export function classifyChatSession(
  workspaceRoot: string | undefined,
  configDir: string
): ChatSessionClassification {
  if (!workspaceRoot || isGenericChatWorkspace(workspaceRoot, configDir)) {
    return { kind: "chat", projectId: "default-chat", projectName: "Mokun Chat" };
  }
  const projectsBase = canonicalizePath(
    path.join(configDir, "Chat Projects", "Projects")
  ).toLowerCase();
  const root = canonicalizePath(workspaceRoot);
  if (root.toLowerCase().startsWith(projectsBase + path.sep)) {
    const manifest = loadChatProjectManifest(workspaceRoot);
    // A chat of a project nobody owns any more is a chat without a project.
    if (isOrphanProjectRoot(configDir, workspaceRoot)) {
      return { kind: "chat", projectId: "default-chat", projectName: "Mokun Chat" };
    }
    const folderName = path.basename(root);
    const projectName = manifest?.name?.trim() || folderName;
    const projectId = manifest?.id?.trim() || slugifyChatName(folderName, folderName);
    return {
      kind: "chat",
      projectId,
      projectName,
      ...(manifest?.icon ? { icon: manifest.icon } : {}),
      ...(manifest?.color ? { color: manifest.color } : {}),
      ...(manifest?.pinned ? { pinned: true } : {})
    };
  }
  // Anything else is a code-mode repo session.
  return { kind: "code", projectId: hashWorkspace(root), projectName: path.basename(root) };
}

export function isGenericChatWorkspace(workspaceRoot: string, configDir?: string): boolean {
  const manifest = loadChatProjectManifest(workspaceRoot);
  if (manifest?.id) return manifest.id === "default-chat";
  if (!configDir) return false;
  const root = canonicalizePath(workspaceRoot).toLowerCase();
  const chatWorkspaceDir = canonicalizePath(path.join(configDir, "Chat Workspace")).toLowerCase();
  return root === chatWorkspaceDir || root.startsWith(chatWorkspaceDir + path.sep);
}

function loadChatProjectManifest(workspaceRoot: string): ChatProjectManifest | null {
  const manifestPath = path.join(workspaceRoot, CHAT_PROJECT_MANIFEST);
  try {
    if (!fs.existsSync(manifestPath)) return null;
    return JSON.parse(fs.readFileSync(manifestPath, "utf8")) as ChatProjectManifest;
  } catch (error) {
    noteSuppressedError("chat-project-context.loadChatProjectManifest", error, "probe");
    return null;
  }
}

/** The folder's manifest says the project is a design (`design` fact). */
export function isDesignProjectRoot(workspaceRoot: string): boolean {
  return normalizeDesignProjectFact(loadChatProjectManifest(workspaceRoot)?.design) !== null;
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

function listImmediateSubdirs(root: string): string[] {
  try {
    if (!fs.existsSync(root)) return [];
    return fs
      .readdirSync(root, { withFileTypes: true })
      .filter(
        (entry) => entry.isDirectory() && entry.name !== ".mokun" && !entry.name.startsWith(".")
      )
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b));
  } catch (error) {
    noteSuppressedError("chat-project-context.listImmediateSubdirs", error, "probe");
    return [];
  }
}

/**
 * The model-facing chat summary, the same for every chat of the project: the
 * head rendered on read — the library fills without a project rebuild — plus
 * the cached project tail.
 */
export function renderChatWorkspaceSummary(
  context: ChatWorkspaceContext,
  projectRoot: string
): string {
  const libraryRoot = chatProjectLibraryRoot(projectRoot);
  return [
    ...chatWorkspaceSummaryHead({
      projectName: context.projectName,
      ...(context.projectSummary ? { projectSummary: context.projectSummary } : {}),
      libraryRoot,
      libraryEntries: listImmediateSubdirs(libraryRoot),
      memoryEnabled: context.memoryEnabled,
      hasProjectManifest: context.hasProjectManifest,
      linkedProjectNames: context.linkedProjectNames,
      design: context.design
    }),
    ...context.tail
  ].join("\n");
}

/** What the model is told of the chat's own: its folder and what it kept in the project. */
export function chatFolderFacts(projectRoot: string, sessionId: string): ChatFolderFacts {
  const root = chatSessionRoot(projectRoot, sessionId);
  return { root, keptFiles: listKeptFiles(root) };
}

function buildMemoryWorkspaceHashes(
  workspaceRoot: string,
  projectName: string,
  readOnlyPaths: ChatProjectReadOnlyPath[],
  configDir?: string
): string[] {
  const projectSlug = slugifyChatName(projectName, "");
  const scopePaths = new Set<string>([workspaceRoot]);

  for (const entry of readOnlyPaths) {
    if (!entry.path || !fs.existsSync(entry.path)) continue;
    const root = path.resolve(entry.path);
    scopePaths.add(root);

    const basenameSlug = slugifyChatName(path.basename(root), "");
    const labelSlug = slugifyChatName(entry.label, "");
    const matchesProjectName =
      projectSlug.length > 0 && (basenameSlug === projectSlug || labelSlug === projectSlug);
    if (!matchesProjectName) continue;

    const parent = path.dirname(root);
    if (parent !== root && !isHomeLevelContainer(parent)) {
      scopePaths.add(parent);
    }
  }

  // Old-format workspace: if the workspace sits directly inside configDir (not in
  // Chat Projects/Projects/), find the matching new-format project and pull in its paths.
  // Comparisons are done case-insensitively because macOS's realpathSync preserves
  // the caller's casing rather than the filesystem's canonical casing.
  if (configDir) {
    const realConfigDir = canonicalizePath(configDir);
    const realWorkspace = canonicalizePath(workspaceRoot);
    const chatProjectsBase = path.join(realConfigDir, "Chat Projects", "Projects");
    const chatWorkspaceDir = path.join(realConfigDir, "Chat Workspace");

    const lw = realWorkspace.toLowerCase();
    const isNewFormat =
      lw.startsWith(chatProjectsBase.toLowerCase() + path.sep) ||
      lw === chatWorkspaceDir.toLowerCase() ||
      lw.startsWith(chatWorkspaceDir.toLowerCase() + path.sep);

    const isInsideConfigDir =
      lw.startsWith(realConfigDir.toLowerCase() + path.sep) ||
      lw.startsWith(configDir.toLowerCase() + path.sep);

    if (!isNewFormat && isInsideConfigDir) {
      // Strip trailing -<digits> from old-format dir names to get the project slug.
      const oldDirSlug = slugifyChatName(path.basename(workspaceRoot).replace(/-\d+$/, ""), "");
      try {
        const indexPath = path.join(configDir, "Chat Projects", "index.json");
        const index = JSON.parse(fs.readFileSync(indexPath, "utf-8")) as {
          projects?: Array<{
            name: string;
            rootPath: string;
            readOnlyPaths?: ChatProjectReadOnlyPath[];
          }>;
        };
        const match = (index.projects ?? []).find((p) => {
          return (
            slugifyChatName(p.name, "") === oldDirSlug ||
            slugifyChatName(path.basename(p.rootPath).replace(/-\d+$/, ""), "") === oldDirSlug
          );
        });
        if (match) {
          scopePaths.add(match.rootPath);
          for (const rop of match.readOnlyPaths ?? []) {
            if (rop.path && rop.enabled !== false && fs.existsSync(rop.path)) {
              scopePaths.add(path.resolve(rop.path));
              const parent = path.dirname(path.resolve(rop.path));
              const basenameSlug = slugifyChatName(
                path.basename(path.resolve(rop.path)).replace(/-\d+$/, ""),
                ""
              );
              if (oldDirSlug && basenameSlug === oldDirSlug && !isHomeLevelContainer(parent)) {
                scopePaths.add(parent);
              }
            }
          }
        }
      } catch (error) {
        // non-fatal — no index or parse error
        noteSuppressedError("chat-project-context.buildMemoryWorkspaceHashes", error, "probe");
      }
    }
  }

  return [...new Set([...scopePaths].map((scopePath) => hashWorkspace(scopePath)))];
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
function projectDocumentLine(workspaceRoot: string, doc: ChatProjectDocument): string {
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

export function buildChatWorkspaceSummary(
  workspaceRoot: string,
  configDir?: string,
  /** The runtime's memory gate (`resolveMemoryFeatureEnabled`); default: projects only. */
  options: { memoryEnabled?: boolean } = {}
): ChatWorkspaceContext {
  const {
    manifest,
    design,
    documents,
    readOnlyPaths,
    readOnlyRoots,
    inContextFiles,
    knowledgeSources
  } = chatProjectSources(workspaceRoot, configDir);
  const projectName = manifest?.name?.trim() || "Mokun Chat";
  const projectSummary = manifest?.summary?.trim();
  const memoryEnabled =
    options.memoryEnabled ?? (design === null && !isGenericChatWorkspace(workspaceRoot, configDir));
  const pathMemoryHashes = memoryEnabled
    ? buildMemoryWorkspaceHashes(workspaceRoot, projectName, readOnlyPaths, configDir)
    : [];
  const linkedMemory = memoryEnabled
    ? resolveMemoryLinks({
        configDir,
        self: { projectId: manifest?.id, root: workspaceRoot },
        memoryLinks: manifest?.memoryLinks
      })
    : { hashes: [], labels: {}, linkedProjectNames: [] };
  const memoryWorkspaceHashes = memoryEnabled
    ? Array.from(new Set([...pathMemoryHashes, ...linkedMemory.hashes]))
    : [];
  const memoryWorkspaceLabels = linkedMemory.labels;

  const lines: string[] = [];
  if (documents.length > 0) {
    lines.push(
      "",
      "Project documents (read-only; open one by its path or search the project knowledge):",
      ...documents.map((doc) => projectDocumentLine(workspaceRoot, doc))
    );
  }

  if (readOnlyPaths.length > 0) {
    lines.push(
      "",
      "Read-only context paths:",
      ...readOnlyPaths.map((entry) => {
        return `- ${entry.label?.trim() || path.basename(entry.path)}: ${entry.path}`;
      })
    );
  }

  return {
    projectRoot: workspaceRoot,
    projectName,
    ...(projectSummary ? { projectSummary } : {}),
    tail: lines,
    linkedProjectNames: linkedMemory.linkedProjectNames,
    design,
    readOnlyRoots,
    inContextFiles,
    knowledgeSources,
    memoryWorkspaceHashes,
    memoryWorkspaceLabels,
    memoryEnabled,
    hasProjectManifest: manifest !== null
  };
}
