/**
 * The store's half of a search: the lanes over the database, fused. Embedding
 * the query and reranking the head happen outside (`project-knowledge-query.ts`),
 * so this takes and returns plain data.
 */

import type { DatabaseSync } from "node:sqlite";

import { CooperativeSlice } from "../utils/cooperative-slice.js";
import type { KnowledgeCandidateQuery } from "./project-knowledge-index-types.js";
import {
  searchNameFeedback,
  searchSubstring,
  searchUnspacedWords,
  searchWordFts
} from "./project-knowledge-lexical-lanes.js";
import {
  bestHitPerFile,
  fuseLanes,
  searchVectors,
  type KnowledgeSearchFilter
} from "./project-knowledge-search.js";
import { searchTrigram } from "./project-knowledge-trigram-lane.js";
import type { ProjectKnowledgeSearchResult } from "./project-knowledge-types.js";
import type { KnowledgeVectorCache } from "./project-knowledge-vector-cache.js";

export async function searchKnowledgeCandidates(
  db: DatabaseSync,
  vectorCache: KnowledgeVectorCache,
  model: string,
  { query, limit, options, head, queryVector }: KnowledgeCandidateQuery
): Promise<ProjectKnowledgeSearchResult[]> {
  const pool = Math.max(limit * 4, 20);
  const filter: KnowledgeSearchFilter = {
    level: options.level ?? "chunks",
    ...(options.pathPrefixes?.length ? { pathPrefixes: options.pathPrefixes } : {})
  };
  const slice = new CooperativeSlice();
  const lanes = [
    await searchWordFts(db, query, pool, filter, { slice }),
    searchTrigram(db, query, pool, filter),
    await searchUnspacedWords(db, query, pool, filter, { slice }),
    queryVector ? await searchVectors(db, vectorCache, model, queryVector, pool, filter) : []
  ];
  // A full scan: only when nothing else found anything.
  if (lanes.every((lane) => lane.length === 0)) {
    lanes.push(await searchSubstring(db, query, pool, filter, { slice }));
  }
  // RRF UNION: an FTS-only or trigram-only hit (a number, an id) survives.
  let ranked = fuseLanes(lanes);
  if (options.folderScoped) {
    lanes.push(await searchNameFeedback(db, ranked, pool, filter, { slice }));
    ranked = fuseLanes(lanes);
  }
  if (options.distinctFiles) ranked = bestHitPerFile(ranked);
  return ranked.slice(0, head);
}

/** Word-FTS lane alone, with the substring scan when it finds nothing (tests, diagnostics). */
export async function searchKnowledgeFts(
  db: DatabaseSync,
  query: string,
  limit: number
): Promise<ProjectKnowledgeSearchResult[]> {
  const filter: KnowledgeSearchFilter = { level: "chunks" };
  const hits = await searchWordFts(db, query, limit, filter);
  return hits.length > 0 ? hits : searchSubstring(db, query, limit, filter);
}
