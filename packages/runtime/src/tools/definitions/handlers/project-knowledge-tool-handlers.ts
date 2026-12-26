import { isViaNavigateFrontdoor, navigationToolMention } from "../../tool-selectors.js";
import { existsSync, readFileSync } from "node:fs";
import { writeFileAtomic } from "../../../utils/atomic-write.js";
import path from "node:path";
import {
  CHAT_PROJECT_MANIFEST,
  chatProjectLibraryRoot,
  chatProjectRootOf
} from "../../../workspace/chat-session-layout.js";
import { addProjectContextFile } from "../../../chat/project-context-files.js";
import { setFileInContext } from "../../../chat/project-documents.js";
import { currentToolCallSignal } from "../../../utils/tool-call-context.js";
import { resolveWorkspaceToolAbsPath } from "../../../workspace/workspace-path-resolve.js";
import type { KnowledgeIndex } from "../../../project-knowledge/project-knowledge-index-types.js";
import type { ProjectKnowledgeSource } from "../../../project-knowledge/project-knowledge-types.js";
import { clearProjectInstructionsCache } from "../../project-instructions.js";
import { CHAT_PROJECT_INSTRUCTIONS_MAX_CHARS } from "../chat-project-limits.js";
import { safeUploadFilename } from "../../../chat/upload-files.js";
import {
  displayGrantedPath,
  mergeGrantKnowledgeSources,
  resolveWorkspaceGrants,
  tryResolveGrantedReadPath,
  type WorkspaceGrant
} from "../../sandbox-roots.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";
import { CheckpointRefusedError, type HandlerWriteContext } from "./tool-write-plane.js";
import { replaceProjectDocument } from "./project-document-replace.js";

import { truncate } from "../../../utils/text-utils.js";
const PROJECT_KNOWLEDGE_TOOL_NAMES = new Set([
  "search_docs",
  "search_project_knowledge",
  "list_project_documents",
  "save_project_document",
  "update_project_instructions"
]);

type ChatProjectManifestShape = Record<string, unknown> & {
  name?: string;
  instructions?: string;
  /** The text the last update replaced — one version back, never more. */
  instructionsPrevious?: { text: string; replacedAt: number };
  documents?: Array<Record<string, unknown>>;
  readOnlyPaths?: Array<Record<string, unknown>>;
};

function readChatProjectManifest(workspaceRoot: string): ChatProjectManifestShape | null {
  try {
    const manifestPath = path.join(chatProjectRootOf(workspaceRoot), CHAT_PROJECT_MANIFEST);
    if (!existsSync(manifestPath)) return null;
    const parsed = JSON.parse(readFileSync(manifestPath, "utf8")) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as ChatProjectManifestShape) : null;
  } catch (error) {
    noteSuppressedError("project-knowledge-tool-handlers.readChatProjectManifest", error, "probe");
    return null;
  }
}

function writeChatProjectManifest(workspaceRoot: string, manifest: ChatProjectManifestShape): void {
  const manifestPath = path.join(chatProjectRootOf(workspaceRoot), CHAT_PROJECT_MANIFEST);
  writeFileAtomic(manifestPath, JSON.stringify(manifest, null, 2));
}

/** `library/<entry>/<file>` when `abs` is a file below the project's library, else null. */
function libraryRefOf(projectRoot: string, abs: string): string | null {
  const rel = path.relative(chatProjectLibraryRoot(projectRoot), path.resolve(abs));
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null;
  return `library/${rel.split(path.sep).join("/")}`;
}

/** Replace the chat project's instructions, keeping the replaced text as one previous version. */
async function updateProjectInstructions(
  args: Record<string, unknown>,
  deps: ProjectKnowledgeToolDeps
): Promise<string> {
  const { workspaceRoot } = deps;
  const manifest = readChatProjectManifest(workspaceRoot);
  if (!manifest) {
    return JSON.stringify({
      success: false,
      error: "This workspace is not a chat project (no project manifest)."
    });
  }
  const instructions = typeof args.instructions === "string" ? args.instructions.trim() : "";
  if (!instructions) throw new Error("update_project_instructions requires instructions");
  const over = instructions.length - CHAT_PROJECT_INSTRUCTIONS_MAX_CHARS;
  if (over > 0) {
    return JSON.stringify({
      success: false,
      error: `The instructions are ${over} characters over the ${CHAT_PROJECT_INSTRUCTIONS_MAX_CHARS} limit; nothing was cut and nothing was saved. Shorten the text and send it again.`
    });
  }
  if (typeof manifest.instructions === "string" && manifest.instructions.trim()) {
    manifest.instructionsPrevious = { text: manifest.instructions, replacedAt: Date.now() };
  }
  manifest.instructions = instructions;
  writeChatProjectManifest(workspaceRoot, manifest);
  clearProjectInstructionsCache();
  await deps.refreshChatWorkspaceContext?.();
  return JSON.stringify({
    success: true,
    message:
      "Project instructions updated. They are active for new requests in this project from now on."
  });
}

export interface ProjectKnowledgeToolDeps {
  workspaceRoot: string;
  readOnlyRoots?: string[];
  /** Workspace grants — every grant (incl. the working folder) is a knowledge source. */
  grants?: readonly WorkspaceGrant[];
  /** A path-scoped search touched these — the folder indexer takes them first. */
  noteDocumentsTouched?: (absPaths: string[]) => void;
  projectKnowledgeIndex?: KnowledgeIndex;
  projectKnowledgeSources?: ProjectKnowledgeSource[];
  refreshChatWorkspaceContext?: () => Promise<void>;
  /** The write plane's capture for `save_project_document` (a new entry, or `replaces`). */
  writeContext?: Pick<HandlerWriteContext, "beforeProjectDocumentReplace" | "beforeWrite">;
  docsyncService?: {
    search(
      query: string,
      options?: { tech?: string; version?: string; limit?: number }
    ): Promise<
      Array<{
        tech: string;
        version: string;
        slug: string;
        url: string;
        trust: string;
        heading: string;
        content: string;
        score: number;
      }>
    >;
  };
}

export type ProjectKnowledgeScope = "documents" | "code" | "all";

function parseScope(value: unknown): ProjectKnowledgeScope {
  return value === "documents" || value === "code" ? value : "all";
}

/**
 * Sources to sync for a given scope.
 *
 * Configured sources are the project's documents and read-only paths. The
 * workspace root is added as a `code` source so source files land in the same
 * FTS + embedding index — retrieval over code was the gap this closes, and
 * reusing the one index means code inherits the reranker and citation plumbing
 * for free. Directory walking already skips node_modules/dist/build and honors
 * `maxFiles`, so the added source is bounded.
 */
function resolveKnowledgeSources(
  configured: ProjectKnowledgeSource[],
  workspaceRoot: string,
  scope: ProjectKnowledgeScope,
  grants: readonly WorkspaceGrant[] = []
): ProjectKnowledgeSource[] {
  const documents = scope === "code" ? [] : mergeGrantKnowledgeSources(configured, { grants });
  if (scope === "documents") return documents;
  return [...documents, { path: workspaceRoot, kind: "code" as const }];
}

/** `refresh: true`: a pass under the running tool call's abort signal, so Stop reaches an index on another thread. */
function refreshKnowledge(
  index: KnowledgeIndex,
  args: Record<string, unknown>,
  deps: ProjectKnowledgeToolDeps
) {
  const sources = resolveKnowledgeSources(
    deps.projectKnowledgeSources ?? [],
    deps.workspaceRoot,
    parseScope(args.scope),
    deps.grants ?? []
  );
  const signal = currentToolCallSignal();
  return index.sync(sources, signal ? { signal } : {});
}

/** Dispatch project-knowledge / chat-project tools. Returns null when unhandled. */
/** `save_project_document`: a file joins the project as a document, or replaces one (`replaces`). */
async function saveProjectDocument(
  args: Record<string, unknown>,
  deps: ProjectKnowledgeToolDeps
): Promise<string> {
  const { workspaceRoot, readOnlyRoots = [] } = deps;
  const manifest = readChatProjectManifest(workspaceRoot);
  if (!manifest) {
    return JSON.stringify({
      success: false,
      error: "This workspace is not a chat project (no project manifest)."
    });
  }
  const rawPath = typeof args.path === "string" ? args.path.trim() : "";
  if (!rawPath) throw new Error("save_project_document requires path");
  // Only files the agent can already see are eligible: the workspace itself
  // or a granted folder (working folder, read-only context). Arbitrary
  // absolute paths would let the agent copy any file on the machine into
  // the project.
  const sourcePath = tryResolveGrantedReadPath(rawPath, {
    workspaceRoot,
    grants: resolveWorkspaceGrants({ grants: deps.grants, readOnlyRoots })
  });
  if (!sourcePath) {
    return JSON.stringify({
      success: false,
      error:
        "save_project_document only accepts files inside the project workspace or the folders granted to this chat. Ask the user to attach the file instead."
    });
  }
  if (!existsSync(sourcePath)) {
    return JSON.stringify({ success: false, error: `File not found: ${rawPath}` });
  }
  const replaces = typeof args.replaces === "string" ? args.replaces.trim() : "";
  if (replaces) return replaceSavedProjectDocument(sourcePath, replaces, deps);
  const fileName = safeUploadFilename(
    typeof args.name === "string" && args.name.trim()
      ? args.name.trim()
      : path.basename(sourcePath),
    "document"
  );
  // Project documents are project files marked In context, reaching every chat
  // through the project library grant. A file already in the library is only
  // marked; any other joins the library as a new entry.
  const projectRoot = chatProjectRootOf(workspaceRoot);
  const libraryRef = libraryRefOf(projectRoot, sourcePath);
  let saved;
  try {
    saved = libraryRef
      ? { ...setFileInContext(projectRoot, libraryRef, true, fileName), ref: libraryRef }
      : addProjectContextFile({
          projectRoot,
          sourcePath,
          filename: path.basename(sourcePath),
          name: fileName,
          userAdded: false,
          fromProject: true,
          ...(deps.writeContext ? { beforeCreate: deps.writeContext.beforeWrite } : {})
        });
  } catch (error) {
    if (error instanceof CheckpointRefusedError) {
      return JSON.stringify({ success: false, error: error.message });
    }
    throw error;
  }
  if (!saved.success) return JSON.stringify({ success: false, error: saved.error });
  await deps.refreshChatWorkspaceContext?.();
  const storedRel = displayGrantedPath(path.join(projectRoot, ...saved.ref.split("/")), {
    workspaceRoot,
    grants: deps.grants ?? []
  });
  return JSON.stringify({
    success: true,
    path: storedRel,
    writtenPaths: libraryRef ? [] : [storedRel],
    message: `Added "${fileName}" to the project's files and marked it In context: persistent project context, indexed for project knowledge search.`
  });
}

/** `save_project_document {replaces}`: one current version of a document Mokun saved. */
async function replaceSavedProjectDocument(
  sourcePath: string,
  replaces: string,
  deps: ProjectKnowledgeToolDeps
): Promise<string> {
  const { workspaceRoot } = deps;
  const replaced = replaceProjectDocument({
    projectRoot: chatProjectRootOf(workspaceRoot),
    sourcePath,
    replaces,
    ...(deps.writeContext ? { writeContext: deps.writeContext } : {})
  });
  if (!replaced.success || !replaced.abs) {
    return JSON.stringify({ success: false, error: replaced.error });
  }
  deps.noteDocumentsTouched?.([replaced.abs]);
  await deps.refreshChatWorkspaceContext?.();
  const storedRel = displayGrantedPath(replaced.abs, { workspaceRoot, grants: deps.grants ?? [] });
  return JSON.stringify({
    success: true,
    path: storedRel,
    writtenPaths: [storedRel],
    message: `Replaced the content of "${replaced.name}"; it stays In context as the one current version.`
  });
}

/** Search the synced documentation. */
async function searchDocs(
  args: Record<string, unknown>,
  deps: ProjectKnowledgeToolDeps
): Promise<string> {
  const { docsyncService } = deps;
  if (!docsyncService) {
    return JSON.stringify({
      success: false,
      error:
        "Local docs are not synced. Suggest the user runs /docsync, or fall back to web_search."
    });
  }
  const query = typeof args.query === "string" ? args.query.trim() : "";
  if (!query) throw new Error("search_docs requires query");
  const maxResults =
    typeof args.maxResults === "number"
      ? Math.max(1, Math.min(20, Math.floor(args.maxResults)))
      : 6;
  const hits = await docsyncService.search(query, {
    ...(typeof args.tech === "string" && args.tech ? { tech: args.tech.toLowerCase() } : {}),
    limit: maxResults
  });
  if (hits.length === 0) {
    return JSON.stringify({
      success: true,
      query,
      results: [],
      message:
        "No matching sections in the locally synced docs. Try different keywords, or use web_search for libraries that are not synced."
    });
  }
  return JSON.stringify({
    success: true,
    query,
    results: hits.map((hit) => ({
      tech: `${hit.tech}@${hit.version}`,
      section: hit.heading || hit.slug,
      url: hit.url,
      trust: hit.trust,
      // Chunks are already token-budgeted (~450 tokens); hard cap defensively.
      content: truncate(hit.content, 4_000, "")
    }))
  });
}

/** Search the project's indexed documents and code. */
async function searchProjectKnowledge(
  args: Record<string, unknown>,
  deps: ProjectKnowledgeToolDeps
): Promise<string> {
  const { workspaceRoot, readOnlyRoots = [], projectKnowledgeIndex } = deps;
  if (!projectKnowledgeIndex) {
    return JSON.stringify({ success: false, error: "Project knowledge index is not available." });
  }
  const query = typeof args.query === "string" ? args.query.trim() : "";
  if (!query) throw new Error("search_project_knowledge requires query");
  const maxResults =
    typeof args.maxResults === "number"
      ? Math.max(1, Math.min(20, Math.floor(args.maxResults)))
      : 8;
  // Opt-in, not opt-out: freshness is the freshness service's job (see
  // `project-knowledge-freshness.ts`). Syncing per search made the first
  // lookup pay a full workspace walk, which is exactly the cost this tool
  // exists to avoid.
  if (args.refresh === true) await refreshKnowledge(projectKnowledgeIndex, args, deps);
  const grants = resolveWorkspaceGrants({ grants: deps.grants, readOnlyRoots });
  const level = args.level === "files" ? "files" : "chunks";
  // `path` narrows to a folder or one file (working folder / workspace relative, or absolute).
  const scopePath =
    typeof args.path === "string" && args.path.trim()
      ? tryResolveGrantedReadPath(args.path.trim(), {
          workspaceRoot,
          grants
        })
      : null;
  if (typeof args.path === "string" && args.path.trim() && !scopePath) {
    return JSON.stringify({
      success: false,
      error: `path is outside the workspace and granted folders: ${args.path}`
    });
  }
  if (scopePath) deps.noteDocumentsTouched?.([scopePath]);
  const results = await projectKnowledgeIndex.search(query, maxResults, {
    level,
    ...(scopePath ? { pathPrefixes: [scopePath] } : {}),
    folderScoped: grants.length > 0
  });
  // Numbered sources enable inline citations: the model cites [S1]/[S2]
  // and ends with a Sources list of file links the GUI makes clickable.
  // A document chunk also carries its ref — the ready-to-call next step.
  const display = (absolute: string) => displayGrantedPath(absolute, { workspaceRoot, grants });
  const numbered = results.map((result, index) => {
    const filePath = result.path ?? "";
    const absolute = filePath ? resolveWorkspaceToolAbsPath(filePath, workspaceRoot) : "";
    const locator = absolute
      ? result.ref
        ? `${display(absolute)}#${result.ref}`
        : display(absolute)
      : undefined;
    return {
      source: `S${index + 1}`,
      ...(absolute ? { fileLink: `file://${absolute}` } : {}),
      ...result,
      ...(locator ? { ref: locator, open: `workspace_read {"ref":"${locator}"}` } : {})
    };
  });
  return JSON.stringify({
    success: true,
    query,
    level,
    status: await projectKnowledgeIndex.status(),
    citationNote:
      level === "files"
        ? `These are file cards (which files are about the query). Search passages inside the best files with ${navigationToolMention(
            "knowledge",
            { viaFrontdoor: isViaNavigateFrontdoor(args) }
          )} {query, path} or open one with workspace_read.`
        : "Cite the snippets you actually use inline as [S1], [S2], … and end your answer with a 'Sources:' section listing each used source as a markdown link to its fileLink. Open a hit in full with its `open` call.",
    results: numbered
  });
}

/** List the documents saved in the project. */
function listProjectDocuments(
  args: Record<string, unknown>,
  deps: ProjectKnowledgeToolDeps
): string {
  const { workspaceRoot } = deps;
  const manifest = readChatProjectManifest(workspaceRoot);
  if (!manifest) {
    return JSON.stringify({
      success: false,
      error: "This workspace is not a chat project (no project manifest)."
    });
  }
  return JSON.stringify({
    success: true,
    project: manifest.name ?? "Untitled",
    instructions: typeof manifest.instructions === "string" ? manifest.instructions : "",
    documents: (manifest.documents ?? []).map((doc: Record<string, unknown>) => ({
      name: doc.name,
      storedPath: doc.storedPath,
      ...(typeof doc.ref === "string" ? { ref: doc.ref } : {}),
      sizeBytes: doc.sizeBytes
    })),
    readOnlyPaths: (manifest.readOnlyPaths ?? []).map((entry: Record<string, unknown>) => ({
      label: entry.label,
      path: entry.path,
      enabled: entry.enabled
    }))
  });
}

export async function handleProjectKnowledgeTool(
  name: string,
  args: Record<string, unknown>,
  deps: ProjectKnowledgeToolDeps
): Promise<string | null> {
  if (!PROJECT_KNOWLEDGE_TOOL_NAMES.has(name)) return null;

  if (name === "search_docs") return searchDocs(args, deps);

  if (name === "search_project_knowledge") return searchProjectKnowledge(args, deps);

  if (name === "list_project_documents") return listProjectDocuments(args, deps);

  if (name === "save_project_document") return saveProjectDocument(args, deps);

  if (name === "update_project_instructions") return updateProjectInstructions(args, deps);

  return null;
}
