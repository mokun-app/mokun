import type { KnowledgeIndex, KnowledgeSearchOptions } from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { knowledgeRootsOf, narrowKnowledgeSearch } from "./knowledge-roots.js";
import { projectRootOf } from "./project-context.js";
import { projectRerankerOf } from "./project-knowledge-config.js";
import { projectSettingsFor } from "./provider-bootstrap.js";
import type { SessionScope } from "./session-scope.js";

/**
 * The shared index as one chat sees it (chat mode): `search` narrowed to the
 * chat's roots, every other member the index's own. Written out member by
 * member so a method added to `KnowledgeIndex` fails to compile here instead
 * of silently reaching past the scope. `defaults` are the chat's own search
 * options (its project's reranker); a caller's own options win.
 */
export function scopedKnowledgeIndex(
  index: KnowledgeIndex,
  roots: () => readonly string[],
  defaults: () => KnowledgeSearchOptions = () => ({})
): KnowledgeIndex {
  return {
    whenReady: () => index.whenReady(),
    configure: (config) => index.configure(config),
    isEmbeddingsEnabled: () => index.isEmbeddingsEnabled(),
    close: () => index.close(),
    status: () => index.status(),
    storage: () => index.storage(),
    countFilesUnder: (folder) => index.countFilesUnder(folder),
    isPaused: () => index.isPaused(),
    setPaused: (paused) => index.setPaused(paused),
    clear: () => index.clear(),
    sourceStatus: (sources) => index.sourceStatus(sources),
    sync: (sources, options) => index.sync(sources, options),
    syncPaths: (paths, sources, options) => index.syncPaths(paths, sources, options),
    pruneOutside: (retainedRoots) => index.pruneOutside(retainedRoots),
    vectorsDrained: () => index.vectorsDrained(),
    search: async (query, limit, options) => {
      const narrowed = narrowKnowledgeSearch({ ...defaults(), ...options }, roots());
      return narrowed ? index.search(query, limit, narrowed) : [];
    },
    searchFts: (query, limit) => index.searchFts(query, limit)
  };
}

/**
 * The knowledge index a conversation may use: chat mode narrows it to the
 * chat's own roots and project reranker, and has none while the chat's project
 * switched knowledge search off. Code mode's one project uses the index as is.
 */
export function knowledgeIndexOf(
  ctx: Pick<
    GuiRuntimeContext,
    "projectKnowledgeIndex" | "isChatMode" | "workspaceRoot" | "configDir" | "settings" | "projects"
  >,
  scope: Pick<SessionScope, "workspaceOverride" | "workingFolder">
): KnowledgeIndex | undefined {
  const index = ctx.projectKnowledgeIndex;
  if (!index || !ctx.isChatMode) return index;
  const settings = projectSettingsFor(ctx, projectRootOf(ctx, scope));
  if (settings.projectKnowledgeEnabled === false) return undefined;
  return scopedKnowledgeIndex(
    index,
    () => knowledgeRootsOf(ctx, scope),
    () => ({ reranker: projectRerankerOf(settings) })
  );
}
