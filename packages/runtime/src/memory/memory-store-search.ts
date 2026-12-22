import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import type { MemoryRecord, MemorySearchQuery } from "./types.js";
import { buildFtsMatchQuery, rowToRecord, type SqlRow } from "./memory-store-schema.js";
import { escapeLikePattern } from "./like-pattern.js";
import { heldAtClause } from "./memory-store-history.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isUnspacedScriptWord, searchTerms } from "../utils/text-segmentation.js";
import { rowsOf } from "../utils/sqlite-file.js";

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000; // @provenance derived

type ScoredRow = { row: SqlRow; score: number };

/** Which rows a search reads: the live ones, or what held at the query's `asOf`. */
function readableRows(
  searchQuery: MemorySearchQuery,
  alias: "" | "m."
): { sql: string; params: number[] } {
  return searchQuery.asOf === undefined
    ? { sql: `${alias}state = 'live'`, params: [] }
    : heldAtClause(alias, searchQuery.asOf);
}

/**
 * Weights 0.6 relevance / 0.25 confidence / 0.15 recency over 30 days, calibrated on
 * `embeddings/calibration/packs-memory-recall.ts` (4 workspaces x 16 invented questions, 44 tune | 20
 * held-out; lexical part only, no embeddings): the answer is in the first five for 40/44 | 19/20, MRR
 * of this order 0.79 | 0.88, after the `recall_memories` re-rank 0.83 | 0.93. Relevance at 0.5 or more
 * keeps those hits for every split of the rest; relevance 0.4 or less with recency 0.4 or more drops
 * them to 29-35 of 44. Confidence and recency trade questions whose answer is the newer of two
 * memories (MRR 0.92 here, 0.75 on relevance alone) against questions whose answer is old (0.56 vs
 * 0.75), and no split wins both; the re-ranked order moves by under 0.005 MRR across splits.
 */
function blendScore(row: SqlRow, relevance: number, now: number): number {
  const recency = Math.max(0, 1 - (now - row.created_at) / THIRTY_DAYS_MS);
  return relevance * 0.6 + row.confidence * 0.25 + recency * 0.15;
}

/**
 * Search memories by keyword — FTS5 BM25, plus a substring lane for words of
 * scripts written without spaces. SQLite `unicode61` indexes a whole Chinese /
 * Japanese / Thai clause as ONE token, so `認証` can never match
 * `ユーザーは認証フローに…` through FTS; the ICU-segmented query words are
 * matched as substrings instead. LIKE fallback when FTS is unavailable.
 */
export function searchMemories(
  db: DatabaseSync,
  ftsAvailable: boolean,
  searchQuery: MemorySearchQuery
): MemoryRecord[] {
  const limit = searchQuery.maxResults ?? 20;

  if (ftsAvailable) {
    const match = buildFtsMatchQuery(searchQuery.searchTerm);
    const unspacedTerms = searchTerms(searchQuery.searchTerm ?? "", 12).filter(
      isUnspacedScriptWord
    );
    if (match || unspacedTerms.length > 0) {
      try {
        // Recency is measured from the moment the search reads.
        const now = searchQuery.asOf ?? Date.now();
        const byId = new Map<string, ScoredRow>();
        const keep = (scored: ScoredRow): void => {
          const existing = byId.get(scored.row.id);
          if (!existing || scored.score > existing.score) byId.set(scored.row.id, scored);
        };
        if (match) {
          for (const scored of ftsLane(db, searchQuery, match, limit, now)) keep(scored);
        }
        for (const scored of unspacedLane(db, searchQuery, unspacedTerms, limit, now)) {
          keep(scored);
        }
        return [...byId.values()]
          .sort((a, b) => b.score - a.score)
          .slice(0, limit)
          .map(({ row }) => rowToRecord(row));
      } catch (error) {
        // FTS query failed unexpectedly — fall through to the LIKE scan.
        noteSuppressedError("memory-store-search.searchMemories", error);
      }
    }
  }

  return likeSearchMemories(db, searchQuery);
}

function ftsLane(
  db: DatabaseSync,
  searchQuery: MemorySearchQuery,
  match: string,
  limit: number,
  now: number
): ScoredRow[] {
  const readable = readableRows(searchQuery, "m.");
  const conditions = ["memories_fts MATCH ?", "m.workspace_hash = ?", readable.sql];
  const params: SQLInputValue[] = [match, searchQuery.workspaceHash, ...readable.params];
  if (searchQuery.category) {
    conditions.push("m.category = ?");
    params.push(searchQuery.category);
  }
  if (searchQuery.minConfidence !== undefined) {
    conditions.push("m.confidence >= ?");
    params.push(searchQuery.minConfidence);
  }
  params.push(limit * 3);
  const sql = `SELECT m.*, bm25(memories_fts, 4.0, 1.0, 2.0) AS fts_rank
    FROM memories_fts JOIN memories m ON m.rowid = memories_fts.rowid
    WHERE ${conditions.join(" AND ")}
    ORDER BY fts_rank ASC LIMIT ?`;
  const rows = rowsOf<SqlRow & { fts_rank: number }>(db.prepare(sql), ...params);
  if (rows.length === 0) return [];
  const ranks = rows.map((r) => r.fts_rank);
  const best = Math.min(...ranks);
  const worst = Math.max(...ranks);
  const span = Math.max(1e-9, worst - best);
  return rows.map((row) => ({
    row,
    score: blendScore(row, (worst - row.fts_rank) / span, now)
  }));
}

/** Substring lane: relevance = share of the query's unspaced-script words found. */
function unspacedLane(
  db: DatabaseSync,
  searchQuery: MemorySearchQuery,
  terms: string[],
  limit: number,
  now: number
): ScoredRow[] {
  if (terms.length === 0) return [];
  const anyTerm = terms.map(() => "(topic LIKE ? OR content LIKE ? OR tags LIKE ?)").join(" OR ");
  const readable = readableRows(searchQuery, "");
  const conditions = ["workspace_hash = ?", readable.sql, `(${anyTerm})`];
  const params: SQLInputValue[] = [searchQuery.workspaceHash, ...readable.params];
  for (const term of terms) params.push(`%${term}%`, `%${term}%`, `%${term}%`);
  if (searchQuery.category) {
    conditions.push("category = ?");
    params.push(searchQuery.category);
  }
  if (searchQuery.minConfidence !== undefined) {
    conditions.push("confidence >= ?");
    params.push(searchQuery.minConfidence);
  }
  params.push(limit * 3);
  const sql = `SELECT * FROM memories WHERE ${conditions.join(" AND ")}
    ORDER BY confidence DESC, created_at DESC LIMIT ?`;
  const rows = rowsOf<SqlRow>(db.prepare(sql), ...params);
  return rows.map((row) => {
    const haystack = `${row.topic}\n${row.content}\n${row.tags}`.toLowerCase();
    const found = terms.filter((term) => haystack.includes(term)).length;
    return { row, score: blendScore(row, found / terms.length, now) };
  });
}

/** Substring scan for when FTS is unavailable or the term has no FTS tokens; `%` and `_` in the term are literal. */
function likeSearchMemories(db: DatabaseSync, searchQuery: MemorySearchQuery): MemoryRecord[] {
  const term = searchQuery.searchTerm.trim();
  if (!term) return [];
  const pattern = `%${escapeLikePattern(term)}%`;
  const readable = readableRows(searchQuery, "");
  const conditions = [
    "workspace_hash = ?",
    readable.sql,
    "(topic LIKE ? ESCAPE '\\' OR content LIKE ? ESCAPE '\\')"
  ];
  const params: SQLInputValue[] = [searchQuery.workspaceHash, ...readable.params, pattern, pattern];

  if (searchQuery.category) {
    conditions.push("category = ?");
    params.push(searchQuery.category);
  }

  if (searchQuery.minConfidence !== undefined) {
    conditions.push("confidence >= ?");
    params.push(searchQuery.minConfidence);
  }

  const limit = searchQuery.maxResults ?? 20;
  params.push(pattern);
  params.push(limit);

  const whereClause = `WHERE ${conditions.join(" AND ")}`;
  const sql = `SELECT * FROM memories ${whereClause} ORDER BY CASE WHEN topic LIKE ? ESCAPE '\\' THEN 1 ELSE 2 END, confidence DESC, created_at DESC LIMIT ?`;

  const rows = rowsOf<SqlRow>(db.prepare(sql), ...params);
  return rows.map((r) => rowToRecord(r));
}
