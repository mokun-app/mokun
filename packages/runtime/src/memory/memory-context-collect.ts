import type { MemoryRecord } from "./types.js";
import { selectMemoriesPreferringPrimary } from "./memory-link-scope.js";
import { mergeMemoryRecords, rankMemoryRecords } from "./workspace-scope.js";
import { countTokens } from "../utils/tokenizer.js";
import { failOpenBounds, withLearnedDeadline } from "../utils/deadline.js";
import { describeCut, opClass } from "../utils/learned-deadline.js";
import { EMBED_OVERLAY_DEADLINE_MS } from "../embeddings/embedding-policy.js";
import { sortByRrf } from "../retrieval/hybrid-fusion.js";
import { formatMemorySearchResults } from "./memory-record-format.js";
import {
  MAX_INDEXED_MEMORIES,
  MEMORY_INDEX_BUDGET_SHARE,
  buildMemoryIndex,
  type MemoryIndex
} from "./memory-index.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import type {
  MemoryInjectionResult,
  ResolvedMemoryInjectionConfig
} from "./memory-injection-config.js";

/**
 * Preference rows ride the confidence baseline on every submit. Keep one only
 * when this turn's query or semantic hits actually selected it.
 */
export function keepQueryRelevantMemories<T extends { id: string; category: string }>(
  memories: readonly T[],
  input: {
    pendingQuery?: string;
    queryHitIds: ReadonlySet<string>;
    semanticIds?: ReadonlySet<string>;
  }
): T[] {
  if (!input.pendingQuery) return [...memories];
  return memories.filter((memory) => {
    if (memory.category !== "preference") return true;
    return input.queryHitIds.has(memory.id) || input.semanticIds?.has(memory.id) === true;
  });
}

/** What one submit's retrieval reads besides the scope: its query and the semantic scores. */
export interface RetrievalInputs {
  pendingQuery: string | undefined;
  semanticScores: Map<string, number> | null;
}

/** Memories for this submit: the confidence baseline blended with the query's lexical and semantic hits. */
export function collectContextMemories(
  config: ResolvedMemoryInjectionConfig,
  { pendingQuery, semanticScores }: RetrievalInputs,
  maxTokens: number
): { memories: MemoryRecord[] } {
  const baseline = config.workspaceHashes.flatMap((workspaceHash) => {
    return config.memoryService.getMemoriesForContext(workspaceHash, {
      maxTokens,
      minConfidence: config.minConfidence,
      maxResults: config.maxMemories
    }).memories;
  });

  // Task-aware blending: pull memories that match the current user request
  // via FTS/BM25 search and merge them with the confidence/recency baseline.
  // Query hits listed first so merge keeps them on id collisions.
  let candidates = baseline;
  let queryHitIds = new Set<string>();
  if (pendingQuery) {
    const queryHits = config.workspaceHashes.flatMap((workspaceHash) => {
      return config.memoryService.search({
        workspaceHash,
        searchTerm: pendingQuery,
        minConfidence: config.minConfidence,
        maxResults: config.maxMemories
      }).results;
    });
    queryHitIds = new Set(queryHits.map((memory) => memory.id));
    candidates = [...queryHits, ...baseline];
  }

  let ranked = rankMemoryRecords(mergeMemoryRecords(candidates), pendingQuery);

  // Hybrid fusion: when semantic scores were computed at submit time, fuse
  // the lexical ranking with the semantic ranking via Reciprocal Rank
  // Fusion (RRF, k=60) — robust, scale-free, and the standard way to merge
  // heterogeneous rankings without fragile score normalization.
  if (semanticScores && semanticScores.size > 0) {
    // Pull in semantic hits the lexical pass missed entirely.
    const known = new Set(ranked.map((m) => m.id));
    for (const memoryId of semanticScores.keys()) {
      if (!known.has(memoryId)) {
        const record = config.memoryService.getById(memoryId);
        if (record && record.confidence >= config.minConfidence) {
          ranked.push(record);
          known.add(memoryId);
        }
      }
    }

    const lexicalOrder = ranked.map((m) => m.id);
    const semanticOrder = [...semanticScores.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([id]) => id);
    ranked = sortByRrf(ranked, (m) => m.id, [lexicalOrder, semanticOrder]);
  }

  const selected = selectMemoriesPreferringPrimary(ranked, {
    primaryWorkspaceHash: config.workspaceHash,
    maxTokens,
    maxResults: config.maxMemories
  });
  const relevant = keepQueryRelevantMemories(selected.memories, {
    ...(pendingQuery ? { pendingQuery: pendingQuery } : {}),
    queryHitIds,
    ...(semanticScores ? { semanticIds: new Set(semanticScores.keys()) } : {})
  });
  return { memories: relevant };
}

/** Memories matching one explicit query, formatted as a search-result message. */
export function searchInjectionMemories(
  config: ResolvedMemoryInjectionConfig,
  query: string
): MemoryInjectionResult {
  try {
    const maxResults = Math.min(config.maxMemories, 10);
    const result = {
      results: rankMemoryRecords(
        mergeMemoryRecords(
          config.workspaceHashes.flatMap((workspaceHash) => {
            return config.memoryService.search({
              workspaceHash,
              searchTerm: query,
              minConfidence: config.minConfidence,
              maxResults
            }).results;
          })
        ),
        query
      ).slice(0, maxResults)
    };

    if (!result.results || result.results.length === 0) {
      return { success: true, memoryCount: 0, tokenEstimate: 0, categoriesIncluded: [] };
    }

    const message = formatMemorySearchResults(query, result.results);
    const categoriesIncluded = [...new Set(result.results.map((m) => m.category))];

    return {
      success: true,
      systemMessage: message,
      memoryCount: result.results.length,
      tokenEstimate: Math.max(16, countTokens(message)),
      categoriesIncluded
    };
  } catch (error) {
    const msg = unknownErrorMessage(error, "Unknown memory error");
    return {
      success: false,
      memoryCount: 0,
      tokenEstimate: 0,
      categoriesIncluded: [],
      error: `Memory search failed: ${msg}`
    };
  }
}

/**
 * The topic index of the conversation's own workspace. While a request can
 * show everything the workspace stores it has no text of its own (an index of
 * what is already shown would say it twice), but it still says what is stored,
 * so a conversation that was given an index earlier keeps it current.
 */
export function collectMemoryIndex(
  config: ResolvedMemoryInjectionConfig,
  maxTokens: number
): MemoryIndex {
  const stored = config.memoryService.list({
    workspaceHash: config.workspaceHash,
    minConfidence: config.minConfidence,
    maxResults: MAX_INDEXED_MEMORIES
  }).results;
  const index = buildMemoryIndex(stored, Math.floor(maxTokens * MEMORY_INDEX_BUDGET_SHARE));
  return stored.length > config.maxMemories ? index : { ...index, text: undefined };
}

/**
 * Semantic similarity of the query to the workspaces' memories. When the shared
 * embedding model is cold or busy the submit degrades to lexical-only
 * retrieval (null); the losing embed keeps running and warms the model for
 * the next submit.
 */
export async function semanticSubmitScores(
  config: ResolvedMemoryInjectionConfig,
  query: string
): Promise<Map<string, number> | null> {
  const embeddings = config.memoryService.embeddings;
  if (!embeddings?.isEnabled()) return null;
  try {
    const scores = await withLearnedDeadline(
      opClass("embed", "memory-submit"),
      failOpenBounds(EMBED_OVERLAY_DEADLINE_MS),
      () => embeddings.semanticSearch(query, config.workspaceHashes, config.maxMemories * 2),
      null,
      (deadline) =>
        console.error(
          `[memory] semantic search ${describeCut(deadline)} — lexical-only retrieval this submit`
        )
    );
    return scores && scores.size > 0 ? scores : null;
  } catch (error) {
    noteSuppressedError("memory-context-collect.semanticScores", error, "best-effort");
    return null;
  }
}
