import { isViaNavigateFrontdoor, navigationToolMention } from "../../tool-selectors.js";
import { currentToolCallSignal } from "../../../utils/tool-call-context.js";
import { resolveWorkspaceToolAbsPath } from "../../../workspace/workspace-path-resolve.js";
import type { KnowledgeIndex } from "../../../project-knowledge/project-knowledge-index-types.js";
import type { ProjectKnowledgeSource } from "../../../project-knowledge/project-knowledge-types.js";
import {
  displayGrantedPath,
  mergeGrantKnowledgeSources,
  resolveWorkspaceGrants,
  tryResolveGrantedReadPath,
  type WorkspaceGrant
} from "../../sandbox-roots.js";
import { type HandlerWriteContext } from "./tool-write-context.js";

import { truncate } from "../../../utils/text-utils.js";
import {
  updateProjectInstructions,
  saveProjectDocument,
  listProjectDocuments
} from "./chat-project-document-handlers.js";
const PROJECT_KNOWLEDGE_TOOL_NAMES = new Set([
  "search_docs",
  "search_project_knowledge",
  "list_project_documents",
  "save_project_document",
  "update_project_instructions"
]);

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

/** Dispatch project-knowledge / chat-project tools. Returns null when unhandled. */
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
