/**
 * The caller's half of a search: embeds the query for the vector lane, asks the
 * store for the fused head (`searchKnowledgeCandidates`) and reranks it. Both
 * models stay with the caller, so the store needs neither.
 */

import type { EmbeddingProvider } from "../embeddings/embedding-provider.js";
import type {
  KnowledgeCandidateQuery,
  KnowledgeSearchOptions
} from "./project-knowledge-index-types.js";
import { rerankProjectKnowledgeResults } from "./project-knowledge-rerank.js";
import type {
  ProjectKnowledgeRerankerConfig,
  ProjectKnowledgeSearchResult
} from "./project-knowledge-types.js";
import { MAX_KNOWLEDGE_SEARCH_RESULTS } from "./project-knowledge-types.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

export interface KnowledgeSearchSettings {
  embeddingsEnabled: boolean;
  reranker: ProjectKnowledgeRerankerConfig | undefined;
  /** Folder-scoped searches rerank with the bundled model when no reranker is configured. */
  folderRerank: boolean;
}

/** `limit` as the number of hits a search keeps. */
export function clampSearchLimit(limit: number): number {
  return Math.max(1, Math.min(MAX_KNOWLEDGE_SEARCH_RESULTS, Math.floor(limit)));
}

/** The query as a vector, or `null` (no vector lane) when the model fails or returns nothing. */
export async function embedKnowledgeQuery(
  provider: Pick<EmbeddingProvider, "embed">,
  query: string
): Promise<Float32Array | null> {
  try {
    const vector = (await provider.embed([query], "query"))[0];
    return vector?.length ? Float32Array.from(vector) : null;
  } catch (error) {
    console.warn(`[project-knowledge] query embedding failed: ${unknownErrorMessage(error)}`);
    return null;
  }
}

function rerankerFor(
  options: KnowledgeSearchOptions,
  settings: KnowledgeSearchSettings
): ProjectKnowledgeRerankerConfig | undefined {
  if (options.rerank === false) return undefined;
  const configured = options.reranker === undefined ? settings.reranker : options.reranker;
  return (
    configured ??
    (options.folderScoped && settings.folderRerank ? { kind: "local" as const } : undefined)
  );
}

export async function searchKnowledge(
  searchCandidates: (request: KnowledgeCandidateQuery) => Promise<ProjectKnowledgeSearchResult[]>,
  provider: Pick<EmbeddingProvider, "embed">,
  settings: KnowledgeSearchSettings,
  query: string,
  limit: number,
  options: KnowledgeSearchOptions
): Promise<ProjectKnowledgeSearchResult[]> {
  const normalized = query.trim();
  if (!normalized) return [];
  const maxResults = clampSearchLimit(limit);
  const reranker = rerankerFor(options, settings);
  const fused = await searchCandidates({
    query: normalized,
    limit: maxResults,
    options: {
      ...(options.level ? { level: options.level } : {}),
      ...(options.pathPrefixes ? { pathPrefixes: options.pathPrefixes } : {}),
      ...(options.folderScoped ? { folderScoped: true } : {}),
      ...(options.distinctFiles ? { distinctFiles: true } : {})
    },
    head: reranker ? Math.max(maxResults * 3, 12) : maxResults,
    queryVector: settings.embeddingsEnabled ? await embedKnowledgeQuery(provider, normalized) : null
  });
  return (await rerankProjectKnowledgeResults(normalized, fused, reranker)).slice(0, maxResults);
}
