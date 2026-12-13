/**
 * Trigram lane: infix and compound matches word tokenization cannot find.
 * `detail=none` keeps the index small and gives the SQL no order, so the lane
 * takes the first matches in rowid order up to a scan budget, verifies them as
 * substrings and ranks them itself.
 */

import type { DatabaseSync } from "node:sqlite";

import { unknownErrorMessage } from "../utils/unknown-error.js";
import {
  CHUNK_COLUMNS,
  filterSql,
  toResult,
  toTrigramQuery,
  trigramTerms,
  type ChunkRecord,
  type KnowledgeSearchFilter
} from "./project-knowledge-search.js";
import type { ProjectKnowledgeSearchResult } from "./project-knowledge-types.js";
import { rowsOf } from "../utils/sqlite-file.js";

export interface TrigramLaneOptions {
  /** Test seam — production uses the lane's default budget. FTS candidates examined before the lane settles for what it found. */
  scanBudget?: number;
}

/**
 * Trigram candidates examined, each a chunk lookup and a filter: about 40 ms worst case.
 * @provenance cap
 */
export const TRIGRAM_SCAN_BUDGET = 12_000;

/**
 * Rowids the trigram lane verifies and ranks. `detail=none` gives the SQL no
 * order, so the pool must hold the best hits itself: a common infix matches
 * thousands of chunks and a pool of 3× the page recovered about 5 % of the old
 * BM25 top 20, 10× (200 to 1000 rows) costs 3 to 12 ms per search.
 */
export function trigramPoolSize(limit: number): number {
  return Math.min(Math.max(limit * 10, 200), 1000);
}

/**
 * Okapi BM25 term-frequency saturation, the published default.
 * @provenance external
 */
const BM25_K1 = 1.2;
/**
 * Okapi BM25 length normalization, the published default.
 * @provenance external
 */
const BM25_B = 0.75;

function countOccurrences(haystack: string, term: string): number {
  let count = 0;
  for (let at = haystack.indexOf(term); at !== -1; at = haystack.indexOf(term, at + term.length)) {
    count += 1;
  }
  return count;
}

/**
 * Keep the candidates that contain a term as a substring and order them by
 * BM25 over those substring counts. `bm25()` is 0 for every row of a
 * `detail=none` table (it holds no phrase counts), so the SQL order is
 * arbitrary and the ranking has to be computed here. The tokenizer folds case
 * in SQLite; `toLowerCase` on both sides matches it for any script.
 */
function verifyAndRank(
  candidates: readonly ChunkRecord[],
  terms: readonly string[]
): Array<{ row: ChunkRecord; score: number }> {
  const docs = candidates
    .map((row) => {
      const haystack = `${row.title}\n${row.text}`.toLowerCase();
      return {
        row,
        length: haystack.length,
        counts: terms.map((t) => countOccurrences(haystack, t))
      };
    })
    .filter((doc) => doc.counts.some((count) => count > 0));
  if (docs.length === 0) return [];
  const averageLength = docs.reduce((sum, doc) => sum + doc.length, 0) / docs.length;
  const idf = terms.map((_, i) => {
    const containing = docs.filter((doc) => doc.counts[i]! > 0).length;
    return Math.log(1 + (docs.length - containing + 0.5) / (containing + 0.5));
  });
  return docs
    .map((doc) => {
      const norm = BM25_K1 * (1 - BM25_B + (BM25_B * doc.length) / averageLength);
      const score = doc.counts.reduce((sum, tf, i) => sum + (idf[i]! * tf) / (tf + norm), 0);
      return { row: doc.row, score };
    })
    .sort((a, b) => b.score - a.score);
}

/**
 * Trigram lane for infix and compound matches. The candidates are the first
 * `scanBudget` rowids the AND-of-trigrams query yields; only those are looked
 * up in `project_knowledge_chunks`, filtered, verified as substrings and ranked.
 * A filter that rejects nearly everything can leave the lane with fewer hits
 * than exist.
 */
export function searchTrigram(
  db: DatabaseSync,
  query: string,
  limit: number,
  filter: KnowledgeSearchFilter,
  options: TrigramLaneOptions = {}
): ProjectKnowledgeSearchResult[] {
  const terms = trigramTerms(query);
  const trigramQuery = toTrigramQuery(query);
  if (!trigramQuery) return [];
  const where = filterSql(filter, "c");
  try {
    const rows = rowsOf<ChunkRecord>(
      db.prepare(
        `SELECT ${CHUNK_COLUMNS}
         FROM (SELECT rowid AS id FROM project_knowledge_trigram
               WHERE project_knowledge_trigram MATCH ? LIMIT ?) t
         JOIN project_knowledge_chunks c ON c.id = t.id
         WHERE ${where.sql}
         LIMIT ?`
      ),
      trigramQuery,
      options.scanBudget ?? TRIGRAM_SCAN_BUDGET,
      ...where.params,
      trigramPoolSize(limit)
    );
    return verifyAndRank(rows, terms)
      .slice(0, limit)
      .map(({ row, score }) => toResult(row, score));
  } catch (error) {
    console.warn(`[project-knowledge] trigram query skipped: ${unknownErrorMessage(error)}`);
    return [];
  }
}
