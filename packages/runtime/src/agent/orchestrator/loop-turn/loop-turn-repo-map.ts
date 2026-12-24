import {
  buildRepoContextMap,
  loadCachedRepoContextMapForBootstrap,
  shouldBuildRepoContextMap
} from "../../repo-context-map/index.js";
import { provenanceEmbeddingProvider } from "../../provenance/provenance-embedding-provider.js";
import type { BootstrapTimer } from "../../bootstrap-timing.js";
import {
  readWorkspaceScanCache,
  resolveWorkspaceScanCacheKey
} from "../../workspace-scan-cache.js";

/** Id of the repo context map in the project layer and in post-compaction re-commits. */
export const REPO_CONTEXT_MAP_CONTROL_KEY = "repo-context-map";

/**
 * Bootstrap repo map sized to what the project layer has left. Returns the
 * rendered prompt, or `null` when the budget or the workspace does not warrant one.
 */
export async function buildBootstrapRepoContextMap(options: {
  workspaceRoot: string;
  userMessage: string;
  budgetTokens: number;
  minBlockTokens: number;
  localizedPaths: readonly string[];
  timer: BootstrapTimer;
}): Promise<string | null> {
  const { workspaceRoot, timer } = options;
  const cachedScan = readWorkspaceScanCache(await resolveWorkspaceScanCacheKey(workspaceRoot));
  const eligible =
    options.budgetTokens >= options.minBlockTokens &&
    (await shouldBuildRepoContextMap(
      workspaceRoot,
      cachedScan?.codeFileSampleCount !== undefined
        ? { cachedCodeFileSampleCount: cachedScan.codeFileSampleCount }
        : undefined
    ));
  if (!eligible) return null;
  let repoMap = loadCachedRepoContextMapForBootstrap(workspaceRoot) ?? null;
  if (repoMap?.prompt) {
    timer.recordCacheHit("repo_context_map");
  } else {
    repoMap = await timer.measure("repo_context_map", () =>
      buildRepoContextMap({
        workspaceRoot,
        userMessage: options.userMessage,
        maxMapTokens: options.budgetTokens,
        chatPaths: options.localizedPaths,
        embeddingProvider: provenanceEmbeddingProvider()
      })
    );
  }
  return repoMap.prompt || null;
}
