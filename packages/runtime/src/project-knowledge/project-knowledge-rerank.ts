import type {
  ProjectKnowledgeRerankerConfig,
  ProjectKnowledgeSearchResult
} from "./project-knowledge-types.js";
import { getLocalReranker, type Reranker } from "../embeddings/local-reranker.js";
import { RERANK_MAX_CANDIDATES, RERANK_SEARCH_DEADLINE_MS } from "../embeddings/reranker-policy.js";
import { failOpenBounds, withLearnedDeadline } from "../utils/deadline.js";
import { describeCut, opClass } from "../utils/learned-deadline.js";

let loggedDeadlineMiss = false;

export async function rerankProjectKnowledgeResults(
  query: string,
  results: ProjectKnowledgeSearchResult[],
  reranker: ProjectKnowledgeRerankerConfig | undefined,
  localReranker: Reranker = getLocalReranker()
): Promise<ProjectKnowledgeSearchResult[]> {
  if (!reranker || results.length <= 1) return results;
  return rerankLocally(query, results, localReranker);
}

/**
 * The on-device model costs ~0.2 s per passage, so only the head of the fused
 * list is rescored; everything below it keeps the retrieval order. A rerank
 * that misses its learned deadline (prior `RERANK_SEARCH_DEADLINE_MS`) keeps the fused order.
 */
async function rerankLocally(
  query: string,
  results: ProjectKnowledgeSearchResult[],
  reranker: Reranker
): Promise<ProjectKnowledgeSearchResult[]> {
  const head = results.slice(0, RERANK_MAX_CANDIDATES);
  const scores = await withLearnedDeadline(
    opClass("rerank", "project-knowledge"),
    failOpenBounds(RERANK_SEARCH_DEADLINE_MS),
    () =>
      reranker.rerank(
        query,
        head.map((result) => result.text)
      ),
    "deadline" as const,
    (deadline) => {
      if (loggedDeadlineMiss) return;
      loggedDeadlineMiss = true;
      console.error(
        `[project-knowledge] rerank missed its deadline (${describeCut(deadline)}) — keeping the fused order`
      );
    }
  );
  if (scores === "deadline") return results;
  if (!scores) return results;
  const reranked = head
    .map((result, index) => ({ ...result, score: scores[index] ?? result.score }))
    .sort((a, b) => b.score - a.score);
  return [...reranked, ...results.slice(RERANK_MAX_CANDIDATES)];
}
