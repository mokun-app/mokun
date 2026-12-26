import fs from "node:fs";
import path from "node:path";

import { chatProjectLibraryRoot, chatSessionRoot } from "../workspace/chat-session-layout.js";
import { chatWorkspaceSummaryHead } from "./chat-workspace-summary.js";
import type { ChatFolderFacts } from "../contracts/chat-folder-facts.js";
import {
  type DesignProjectFact,
  normalizeDesignProjectFact
} from "../tools/artifact/design-project.js";
import type { InContextFile } from "../tools/sandbox-roots.js";
import { listKeptFiles } from "../workspace/chat-kept.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import type { ProjectKnowledgeSource } from "../project-knowledge/project-knowledge-types.js";
import { canonicalizePath, hashWorkspace } from "../utils/canonical-path.js";
import { resolveMemoryLinks } from "./memory-links.js";
import { isOrphanProjectRoot } from "./chat-project-index.js";
import { slugifyChatName } from "./chat-name-slug.js";
import { buildMemoryWorkspaceHashes } from "./chat-memory-scope.js";
import {
  chatProjectSources,
  loadChatProjectManifest,
  projectDocumentLine
} from "./chat-project-sources.js";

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

/** The folder's manifest says the project is a design (`design` fact). */
export function isDesignProjectRoot(workspaceRoot: string): boolean {
  return normalizeDesignProjectFact(loadChatProjectManifest(workspaceRoot)?.design) !== null;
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
