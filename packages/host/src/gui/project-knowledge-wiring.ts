import {
  ProjectKnowledgeFreshnessService,
  configureDocumentArtifactDiskCache,
  mergeGrantKnowledgeSources,
  openKnowledgeIndex
} from "@mokun/runtime";
import type { ProjectKnowledgeSource } from "@mokun/runtime";

import { startDesignSourceSync } from "./design-source-sync-wiring.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { retainedKnowledgeRoots } from "@mokun/runtime";
import { projectKnowledgeSources, projectReadOnlyRoots } from "./knowledge-roots.js";
import { effectiveWorkingFolder, projectRootOf } from "@mokun/runtime";
import {
  CHAT_KNOWLEDGE_MAX_FILES,
  buildProjectKnowledgeConfig,
  knowledgeDocumentCacheDir
} from "@mokun/runtime";
import { projectSettingsFor } from "@mokun/runtime";

/** Knowledge search is on for the project at `root` (it inherits the process value until it stores one). */
function knowledgeEnabledFor(ctx: GuiRuntimeContext, root: string): boolean {
  return projectSettingsFor(ctx, root).projectKnowledgeEnabled !== false;
}

/** A project's search switches changed: the shared index opens or closes for it, and its sources are read again. */
export async function applyKnowledgeSwitches(
  ctx: GuiRuntimeContext,
  changed: readonly string[]
): Promise<void> {
  if (changed.includes("projectKnowledgeEnabled")) await syncKnowledgeIndex(ctx);
  if (changed.includes("projectKnowledgeEnabled") || changed.includes("projectRerankerEnabled")) {
    ctx.projectKnowledgeFreshness?.sourcesChanged();
  }
}

/** Some project this runtime served wants knowledge search: the shared index stays open for it. */
function anyProjectWantsKnowledge(ctx: GuiRuntimeContext): boolean {
  return ctx.projects.known().some((project) => knowledgeEnabledFor(ctx, project.root));
}

/**
 * Working folders of projects with knowledge search on: a live chat's own or
 * inherited one, and every served project's own folder (indexed without a live
 * chat, like its documents).
 */
function liveWorkingFolders(ctx: GuiRuntimeContext): string[] {
  const chats = ctx.sessionHost
    .liveScopes()
    .filter((scope) => !ctx.isChatMode || knowledgeEnabledFor(ctx, projectRootOf(ctx, scope)))
    .map((scope) => effectiveWorkingFolder(ctx, scope)?.path);
  const projects = ctx.isChatMode
    ? ctx.projects
        .known()
        .filter((project) => knowledgeEnabledFor(ctx, project.root))
        .map((project) => project.workingFolder)
    : [];
  return [
    ...new Set([...chats, ...projects].filter((folder): folder is string => Boolean(folder)))
  ];
}

/** What the index keeps fresh: chat — every served project that has knowledge on, plus its live chats' folders; code — the workspace source. */
function knowledgeSources(ctx: GuiRuntimeContext): ProjectKnowledgeSource[] {
  if (!ctx.isChatMode) return [{ path: ctx.workspaceRoot, kind: "code" as const }];
  const projects = ctx.projects.known().filter((p) => knowledgeEnabledFor(ctx, p.root));
  return liveWorkingFolders(ctx).reduce(
    (sources, workingFolder) => mergeGrantKnowledgeSources(sources, { workingFolder }),
    projects.flatMap(projectKnowledgeSources)
  );
}

/** Watchers: one per granted folder (the workspace root has its own) and per served project's read-only root. */
function knowledgeWatchRoots(ctx: GuiRuntimeContext): string[] {
  if (!ctx.isChatMode) return [];
  const projects = ctx.projects.known().filter((p) => knowledgeEnabledFor(ctx, p.root));
  return [...liveWorkingFolders(ctx), ...new Set(projects.flatMap(projectReadOnlyRoots))];
}

/** The freshness service of the open index: watchers, the reconcile and the orphan prune. */
function startKnowledgeFreshness(ctx: GuiRuntimeContext): void {
  const index = ctx.projectKnowledgeIndex;
  if (!index) return;
  // workspace_read on this thread shares the extracted-document disk tier with
  // the index, wherever the index runs.
  configureDocumentArtifactDiskCache({ dir: knowledgeDocumentCacheDir(ctx.configDir) });
  // Watcher-driven, not poll-driven: a 5-minute interval was both too slow for
  // code mode (the agent edits a file, then searches for it) and too coarse
  // (every tick re-walked the whole workspace). The service re-indexes the paths
  // that actually changed and keeps a slow full reconcile as the backstop.
  ctx.projectKnowledgeFreshness = new ProjectKnowledgeFreshnessService({
    workspaceRoot: ctx.workspaceRoot,
    index,
    getSources: () => knowledgeSources(ctx),
    getWatchRoots: () => knowledgeWatchRoots(ctx),
    ...(ctx.isChatMode ? { maxFiles: CHAT_KNOWLEDGE_MAX_FILES } : {}),
    // Chat shares one index across projects: rows of folders no project (on
    // disk) or chat refers to any more are dropped after a full reconcile.
    getRetainedRoots: () =>
      ctx.isChatMode ? retainedKnowledgeRoots(ctx.configDir, knowledgeSources(ctx)) : null,
    // Progress rides the state snapshot, through the broadcaster's coalescer.
    onProgress: () => ctx.ipcServer?.scheduleStateBroadcast()
  });
  ctx.projectKnowledgeFreshness.start();
}

/**
 * Keeps the knowledge index fresh: the source set per surface, the watchers,
 * the reconcile and the orphan prune. The designs that hold a codebase's
 * system follow the same read-only roots (`design-source-sync-wiring.ts`).
 * Returns the stop function of both.
 *
 * Project documents and read-only context paths change on disk while the app
 * runs: retrieval should never serve stale text. In code mode the agent is
 * also the thing changing those files, so a stale index is worse than none.
 * Chat shares one index across the projects this runtime served (a chat's
 * searches are narrowed to its own project — `scopedKnowledgeIndex`); a
 * project stays indexed after its chats went idle, so reopening it costs
 * nothing, and a project with knowledge search off contributes no sources.
 */
export function startProjectKnowledgeFreshness(ctx: GuiRuntimeContext): () => void {
  const stopDesignSourceSync = startDesignSourceSync(ctx);
  ctx.designSourceSync = stopDesignSourceSync;
  startKnowledgeFreshness(ctx);
  return () => {
    stopDesignSourceSync();
    ctx.projectKnowledgeFreshness?.stop();
    ctx.projectKnowledgeFreshness = undefined;
  };
}

/**
 * Open, reconfigure or close the shared index after a knowledge switch moved.
 * Chat: open while ANY served project has knowledge search on (each project's
 * own switch gates its sources and searches); code mode builds its index at
 * boot, reranker and embedding switches still apply to it live.
 */
export async function syncKnowledgeIndex(ctx: GuiRuntimeContext): Promise<void> {
  if (!ctx.isChatMode) {
    ctx.projectKnowledgeIndex?.configure(buildProjectKnowledgeConfig(ctx.settings));
    return;
  }
  const config = (knowledgeWanted: boolean) =>
    buildProjectKnowledgeConfig(ctx.settings, { perSearchReranker: true, knowledgeWanted });
  if (anyProjectWantsKnowledge(ctx)) {
    if (ctx.projectKnowledgeIndex) {
      ctx.projectKnowledgeIndex.configure(config(true));
      return;
    }
    ctx.projectKnowledgeIndex = openKnowledgeIndex({
      workspaceRoot: ctx.workspaceRoot,
      documentCacheDir: knowledgeDocumentCacheDir(ctx.configDir),
      ...config(true)
    });
    startKnowledgeFreshness(ctx);
    return;
  }
  // The file is released before a later switch-on opens it again.
  const closing = ctx.projectKnowledgeIndex;
  ctx.projectKnowledgeIndex = undefined;
  ctx.projectKnowledgeFreshness?.stop();
  ctx.projectKnowledgeFreshness = undefined;
  await closing?.close();
}
