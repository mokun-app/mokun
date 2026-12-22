/**
 * Query building, the vector lane and the fusion of the project knowledge
 * index's lanes — fused by true RRF UNION so an FTS-only hit (a number, an id,
 * an exact name) survives, then optionally reranked.
 *
 * Lexical lanes (word FTS, trigram, unspaced words, name feedback, substring):
 * `project-knowledge-lexical-lanes.ts`. Vectors: scored by `KnowledgeVectorCache`
 * (`project-knowledge-vector-cache.ts`).
 */

import type { DatabaseSync } from "node:sqlite";

import { fuseRrfOrder } from "../retrieval/hybrid-fusion.js";
import {
  foldLatinDiacritics,
  isUnspacedScriptWord,
  segmentWords
} from "../utils/text-segmentation.js";
import { escapeLike, trimSnippet } from "./project-knowledge-helpers.js";
import type { KnowledgeVectorCache } from "./project-knowledge-vector-cache.js";
import type { ProjectKnowledgeSearchResult } from "./project-knowledge-types.js";
import { trimTrailing } from "../utils/char-trim.js";

export type KnowledgeSearchLevel = "chunks" | "files";

export interface KnowledgeSearchFilter {
  level: KnowledgeSearchLevel;
  /** Absolute path prefixes (a folder or one file) the hits must lie in. */
  pathPrefixes?: readonly string[];
}

/** The columns of a {@link ChunkRecord}, for a chunk table aliased `c`. */
export const CHUNK_COLUMNS = "c.id, c.path, c.title, c.chunk_index, c.text, c.ref, c.kind";

export interface ChunkRecord {
  id: number;
  path: string;
  title: string;
  chunk_index: number;
  text: string;
  ref: string | null;
  kind: string;
}

const MAX_QUERY_TERMS = 12; // @provenance cap

/**
 * Query words in any script: ICU word segmentation (Chinese / Japanese / Thai
 * split into words), Latin accents folded like the `unicode61` index.
 */
export function normalizeTerms(query: string): string[] {
  const words = segmentWords(foldLatinDiacritics(query).toLowerCase()).filter(
    (word) => [...word].length >= 2
  );
  return [...new Set(words)].slice(0, MAX_QUERY_TERMS);
}

/** `term` as an FTS5 string. */
export function ftsQuote(term: string): string {
  return `"${term.replace(/"/g, '""')}"`;
}

/** Exact term, plus its prefix form for longer terms. */
export function wordFtsClause(term: string): string {
  const quoted = ftsQuote(term);
  return term.length >= 4 ? `${quoted} OR ${quoted}*` : quoted;
}

/** What {@link wordFtsClause} matches, as one phrase: the prefix form is a superset of the exact one. */
export function wordFtsMatches(term: string): string {
  return term.length >= 4 ? `${ftsQuote(term)}*` : ftsQuote(term);
}

/** Word-FTS query: the clauses of the query's terms OR'd. */
export function toWordFtsQuery(query: string): string {
  return normalizeTerms(query).map(wordFtsClause).join(" OR ");
}

/**
 * The ≥3-char terms the trigram lane looks for. A run of an unspaced script is
 * a whole clause, so it is searched by its words instead.
 */
export function trigramTerms(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^\p{L}\p{N}_.-]+/u)
    .flatMap((term) => (isUnspacedScriptWord(term) ? segmentWords(term) : [term]))
    .filter((term) => [...term].length >= 3)
    .slice(0, 6);
}

/**
 * Past this many characters a term's candidate query stops growing; the substring check covers the rest.
 * @provenance cap
 */
const MAX_TRIGRAM_QUERY_CHARS = 48;

/**
 * Trigram query for `detail=none` tables, which reject phrases: a term is the
 * AND of its trigrams, terms are OR'd. It over-selects (the trigrams may lie
 * apart), so hits are verified as substrings (`searchTrigram`).
 */
export function toTrigramQuery(query: string): string {
  return trigramTerms(query)
    .map((term) => {
      const chars = [...term].slice(0, MAX_TRIGRAM_QUERY_CHARS);
      const grams = new Set<string>();
      for (let i = 0; i + 3 <= chars.length; i++) grams.add(chars.slice(i, i + 3).join(""));
      return `(${[...grams].map((gram) => `"${gram.replace(/"/g, '""')}"`).join(" AND ")})`;
    })
    .join(" OR ");
}

export function filterSql(
  filter: KnowledgeSearchFilter,
  alias: string
): { sql: string; params: string[] } {
  const clauses = [filter.level === "files" ? `${alias}.kind = 'card'` : `${alias}.kind != 'card'`];
  const params: string[] = [];
  if (filter.pathPrefixes?.length) {
    const parts = filter.pathPrefixes.map(
      () => `(${alias}.path = ? OR ${alias}.path LIKE ? ESCAPE '\\')`
    );
    clauses.push(`(${parts.join(" OR ")})`);
    for (const prefix of filter.pathPrefixes) {
      params.push(prefix, `${escapeLike(trimTrailing(prefix, "/"))}/%`);
    }
  }
  return { sql: clauses.join(" AND "), params };
}

export function toResult(row: ChunkRecord, score: number): ProjectKnowledgeSearchResult {
  return {
    path: row.path,
    title: row.title,
    chunkIndex: row.chunk_index,
    score,
    text: trimSnippet(row.text),
    ...(row.ref ? { ref: row.ref } : {}),
    ...(row.kind === "card" ? { kind: "card" as const } : {})
  };
}

/** The vector lane: top chunks by cosine to `queryVector`, among the vectors of `model`. */
export async function searchVectors(
  db: DatabaseSync,
  cache: KnowledgeVectorCache,
  model: string,
  queryVector: Float32Array,
  limit: number,
  filter: KnowledgeSearchFilter
): Promise<ProjectKnowledgeSearchResult[]> {
  if (queryVector.length === 0) return [];
  // Over-fetch: filters apply after scoring.
  const top = await cache.topIds(model, queryVector, limit * 8);
  if (top.length === 0) return [];
  const where = filterSql(filter, "c");
  const select = db.prepare(
    `SELECT c.id, c.path, c.title, c.chunk_index, c.text, c.ref, c.kind FROM project_knowledge_chunks c WHERE c.id = ? AND ${where.sql}`
  );
  const out: ProjectKnowledgeSearchResult[] = [];
  for (const hit of top) {
    const row = select.get(hit.id, ...where.params) as ChunkRecord | undefined;
    if (row) out.push(toResult(row, hit.score));
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * How many of the first pass's best files lend their names to the feedback
 * lane. Measured 2026-10-07 (EmbeddingGemma 2, fused lanes; key files of 9
 * dev requests in the 79- and 17-file dev folders plus the 79-file one buried
 * in 300 / 1,225 unrelated docs): key files among the first 30 files — no
 * feedback 64/76, from the best 8 files 70/76, 12 → 69, 16 → 65 (names of
 * more files get generic and pull unrelated files in).
 * @provenance measured
 */
export const FEEDBACK_SOURCE_FILES = 8;

/** Words of a file name (no extension), any script, folded like the FTS tokenizer. */
export function fileNameTerms(filePath: string): string[] {
  const base = filePath.split(/[\\/]/).pop() ?? "";
  return (
    foldLatinDiacritics(base.replace(/\.[^.]+$/, ""))
      .toLowerCase()
      .match(/[\p{L}\p{M}\p{N}]{2,}/gu) ?? []
  );
}

/** The best hit of each file, in order: a page that lists that many files. */
export function bestHitPerFile(
  results: readonly ProjectKnowledgeSearchResult[]
): ProjectKnowledgeSearchResult[] {
  const seen = new Set<string>();
  return results.filter((result) => !seen.has(result.path) && Boolean(seen.add(result.path)));
}

export function resultKey(result: ProjectKnowledgeSearchResult): string {
  return `${result.path}:${result.chunkIndex}`;
}

/** RRF UNION of the lanes (best-first); every lane's hits survive. */
export function fuseLanes(
  lanes: ReadonlyArray<readonly ProjectKnowledgeSearchResult[]>
): ProjectKnowledgeSearchResult[] {
  const byKey = new Map<string, ProjectKnowledgeSearchResult>();
  for (const lane of lanes) {
    for (const result of lane)
      if (!byKey.has(resultKey(result))) byKey.set(resultKey(result), result);
  }
  const order = fuseRrfOrder(lanes.map((lane) => lane.map(resultKey)));
  return order.map((key) => byKey.get(key)!).filter(Boolean);
}
