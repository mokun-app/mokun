import {
  findWorkspaceFiles,
  REPO_CONTEXT_MAP_FILE_RE
} from "../../workspace/workspace-scan-utils.js";
import { failOpenBounds, withLearnedDeadline } from "../../utils/deadline.js";
import { opClass } from "../../utils/learned-deadline.js";
import {
  isCodegraphDatabaseAvailable,
  listCodegraphFilePaths,
  rankFilesFromCodegraph
} from "./codegraph-graph.js";
import { buildPersonalization } from "./personalization.js";
import {
  estimateMapTokens,
  formatRepoContextMapPrompt,
  renderRepoContextMapText,
  repoContextMapHeaderTokens
} from "./render.js";
import {
  loadRepoContextMapArtifact,
  saveRepoContextMapArtifact
} from "./repo-context-map-store.js";
import { boostRankedFilesWithSemantic } from "./semantic-rank.js";
import {
  loadSymbolIndexFiles,
  rankFilesFromSymbolIndex,
  readSymbolIndexFilesIfPresent
} from "./symbol-graph.js";
import type { RankedFileEntry, RepoContextMapInput, RepoContextMapResult } from "./types.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/**
 * Prior deadline of the semantic boost until its class has latency samples:
 * it embeds up to 120 file documents, so it gets four times the per-submit
 * overlay prior. Past it the map keeps the structural ranking.
 * @provenance prior
 */
const SEMANTIC_REPO_MAP_DEADLINE_MS = 6_000;

function normalizeRepoPaths(paths: string[]): string[] {
  return [...new Set(paths.map((p) => p.replace(/\\/g, "/")))];
}

async function collectRepoPaths(workspaceRoot: string, hasCodegraph: boolean) {
  const scanned = await findWorkspaceFiles({
    workspaceRoot: workspaceRoot,
    limit: 400,
    filePattern: REPO_CONTEXT_MAP_FILE_RE
  });
  const indexedFiles = readSymbolIndexFilesIfPresent(workspaceRoot);
  const codegraphPaths = hasCodegraph ? await listCodegraphFilePaths(workspaceRoot) : [];
  const allPaths = normalizeRepoPaths([
    ...scanned,
    ...Object.keys(indexedFiles),
    ...codegraphPaths
  ]);
  return { indexedFiles, allPaths };
}

/** Ranks by the code graph, else by the symbol index; null when neither has files. */
async function rankRepoFiles(
  input: RepoContextMapInput,
  personalization: Awaited<ReturnType<typeof buildPersonalization>>,
  chatPaths: Set<string>
) {
  let source: RepoContextMapResult["source"] = "symbol-index";
  let ranked =
    (await rankFilesFromCodegraph({
      workspaceRoot: input.workspaceRoot,
      personalization,
      chatPaths
    })) ?? null;

  if (ranked) {
    source = "codegraph";
  } else {
    const files = await loadSymbolIndexFiles(input.workspaceRoot);
    if (Object.keys(files).length === 0) {
      return null;
    }
    ranked = rankFilesFromSymbolIndex({
      files,
      personalization,
      userMessage: input.userMessage,
      chatPaths
    });
  }
  return { ranked, source };
}

export async function buildRepoContextMap(
  input: RepoContextMapInput
): Promise<RepoContextMapResult> {
  const maxMapTokens = input.maxMapTokens;
  const chatPaths = new Set((input.chatPaths ?? []).map((p) => p.replace(/\\/g, "/")));
  const hasCodegraph = isCodegraphDatabaseAvailable(input.workspaceRoot);

  const { indexedFiles, allPaths } = await collectRepoPaths(input.workspaceRoot, hasCodegraph);

  if (!hasCodegraph && Object.keys(indexedFiles).length === 0 && allPaths.length < 3) {
    return emptyResult("none");
  }
  if (allPaths.length === 0) {
    return emptyResult("none");
  }

  const personalization = await buildPersonalization({
    workspaceRoot: input.workspaceRoot,
    allPaths,
    userMessage: input.userMessage,
    chatPaths: [...chatPaths],
    ...(input.modifiedPaths !== undefined ? { modifiedPaths: input.modifiedPaths } : {})
  });

  const base = await rankRepoFiles(input, personalization, chatPaths);
  if (!base) return emptyResult("none");
  let { ranked } = base;
  let source: RepoContextMapResult["source"] = base.source;

  const semantic = await maybeBoostWithSemantic({
    rankedFiles: ranked.rankedFiles,
    indexedFiles,
    input
  });
  if (semantic.applied) {
    ranked = { ...ranked, rankedFiles: semantic.rankedFiles };
    source = source === "codegraph" ? "codegraph+semantic" : "symbol-index+semantic";
  }

  // `maxMapTokens` caps the finished PROMPT, header included. Capping only
  // the map text and multiplying it 4× when no chat files are open would render
  // a 4k default as ~16k into a 6k project layer — the renderer would truncate or
  // drop the map outright and the ranking work would be thrown away. A budget the
  // caller cannot rely on is worse than none.
  const mapText = await renderRepoContextMapText(
    input.workspaceRoot,
    ranked.rankedFiles,
    Math.max(0, maxMapTokens - repoContextMapHeaderTokens(source)),
    chatPaths
  );

  if (!mapText.trim()) return emptyResult(source);

  const prompt = formatRepoContextMapPrompt(mapText, source);
  const estimatedTokens = estimateMapTokens(prompt);
  const result: RepoContextMapResult = {
    text: mapText,
    prompt,
    source,
    fileCount: ranked.rankedFiles.length,
    estimatedTokens
  };

  await saveRepoContextMapArtifact(input.workspaceRoot, mapText, {
    updatedAt: new Date().toISOString(),
    source,
    estimatedTokens,
    fileCount: result.fileCount
  });

  return result;
}

async function maybeBoostWithSemantic(options: {
  rankedFiles: RankedFileEntry[];
  indexedFiles: Awaited<ReturnType<typeof readSymbolIndexFilesIfPresent>>;
  input: RepoContextMapInput;
}): Promise<{ rankedFiles: RankedFileEntry[]; applied: boolean }> {
  const provider = options.input.embeddingProvider;
  if (!provider) return { rankedFiles: options.rankedFiles, applied: false };

  const result = await withLearnedDeadline(
    opClass("embed", "semantic-repo-map"),
    failOpenBounds(SEMANTIC_REPO_MAP_DEADLINE_MS),
    () =>
      boostRankedFilesWithSemantic({
        rankedFiles: options.rankedFiles,
        indexedFiles: options.indexedFiles,
        userMessage: options.input.userMessage,
        provider
      }),
    null
  ).catch((error: unknown) => {
    noteSuppressedError("repo-context-map.maybeBoostWithSemantic", error, "probe");
    return null;
  });

  return result ?? { rankedFiles: options.rankedFiles, applied: false };
}

export async function shouldBuildRepoContextMap(
  workspaceRoot: string,
  options?: { cachedCodeFileSampleCount?: number }
): Promise<boolean> {
  if (isCodegraphDatabaseAvailable(workspaceRoot)) return true;
  const files = readSymbolIndexFilesIfPresent(workspaceRoot);
  if (Object.keys(files).length > 0) return true;
  if (options?.cachedCodeFileSampleCount !== undefined) {
    return options.cachedCodeFileSampleCount >= 3;
  }
  const scanned = await findWorkspaceFiles({
    workspaceRoot,
    limit: 20,
    filePattern: REPO_CONTEXT_MAP_FILE_RE
  });
  return scanned.length >= 3;
}

/** Reuse persisted map at submit-start when the artifact is still fresh. */
const DEFAULT_CACHED_REPO_MAP_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // @provenance derived

export function loadCachedRepoContextMapForBootstrap(
  workspaceRoot: string,
  maxAgeMs = DEFAULT_CACHED_REPO_MAP_MAX_AGE_MS
): RepoContextMapResult | null {
  const artifact = loadRepoContextMapArtifact(workspaceRoot);
  if (!artifact?.text.trim()) return null;
  const updatedAt = Date.parse(artifact.meta.updatedAt);
  if (!Number.isFinite(updatedAt) || Date.now() - updatedAt > maxAgeMs) return null;
  const prompt = formatRepoContextMapPrompt(artifact.text, artifact.meta.source);
  if (!prompt.trim()) return null;
  return {
    text: artifact.text,
    prompt,
    source: artifact.meta.source,
    fileCount: artifact.meta.fileCount,
    estimatedTokens: artifact.meta.estimatedTokens
  };
}

function emptyResult(source: RepoContextMapResult["source"]): RepoContextMapResult {
  return { text: "", prompt: "", source, fileCount: 0, estimatedTokens: 0 };
}
