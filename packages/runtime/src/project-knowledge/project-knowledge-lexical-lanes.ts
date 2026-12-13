/**
 * The lexical lanes of the knowledge index (word FTS, unspaced words,
 * file-name feedback, substring fallback; the trigram lane has its own module). They run on the runtime's main thread,
 * which also serves IPC, so each lane bounds the work one search can ask of it:
 *
 * - word FTS: `bm25()` visits every match, and `ORDER BY rank` sorts them, so
 *   the terms are chosen by how many chunks they match (`boundedFtsQuery`) and
 *   the ranked ids are filtered and hydrated one by one, never joined whole;
 * - LIKE scans: id windows sized to a few milliseconds each, with a yield
 *   between windows.
 *
 * FTS5 cannot be windowed: every statement re-reads the phrase doclists for
 * its idf and its `rowid` bound is not a seek, so a window costs about as much
 * as the whole query.
 */

import type { DatabaseSync, StatementSync } from "node:sqlite";

import { CooperativeSlice, STEPS_PER_CLOCK_READ } from "../utils/cooperative-slice.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { escapeLike } from "./project-knowledge-helpers.js";
import {
  CHUNK_COLUMNS,
  fileNameTerms,
  filterSql,
  FEEDBACK_SOURCE_FILES,
  ftsQuote,
  normalizeTerms,
  toResult,
  wordFtsClause,
  wordFtsMatches,
  type ChunkRecord,
  type KnowledgeSearchFilter
} from "./project-knowledge-search.js";
import type { ProjectKnowledgeSearchResult } from "./project-knowledge-types.js";
import { isUnspacedScriptWord } from "../utils/text-segmentation.js";
import { rowsOf } from "../utils/sqlite-file.js";

export interface LaneOptions {
  /** Shared by the lanes of one search so their yields count against the same slice. */
  slice?: CooperativeSlice;
  /** Test seam — production uses `WORD_POSTING_BUDGET`. Chunks the terms of one FTS query may match in total; see {@link boundedFtsQuery}. */
  postingBudget?: number;
}

/**
 * Matches one word-FTS statement may rank: about 20 ms of `bm25()` (measured
 * 2 µs per match on the 107k-chunk benchmark index). An index with fewer chunks
 * than this ranks every term, as it always did.
 * @provenance measured
 */
export const WORD_POSTING_BUDGET = 8_192;

/**
 * How much wider the cap is when every term exceeded the budget and the rarest must be found.
 * @provenance design
 */
const COMMON_TERM_RECOUNT_FACTOR = 16;

/**
 * Window length a LIKE scan aims for, and the id span it starts from.
 * @provenance design
 */
const WINDOW_TARGET_MS = 10;
/**
 * Starting width of a LIKE scan window; the scan doubles or halves it from the time each window took.
 * @provenance prior
 */
const INITIAL_WINDOW_IDS = 4_096;
/**
 * Narrowest window the scan shrinks to.
 * @provenance cap
 */
const MIN_WINDOW_IDS = 256;
/**
 * Widest window the scan grows to.
 * @provenance cap
 */
const MAX_WINDOW_IDS = 4_194_304;

/**
 * The OR query of the terms whose matches fit the budget, rarest first. A term
 * matching more chunks than the budget (a word on every page) says little
 * about which chunk is best and would make `bm25()` read most of the index;
 * it is left out while a rarer term remains. When every term is that common
 * the rarest one is kept anyway: a query of one common word must still find
 * its chunks, at a cost above the budget. Matches are counted up to the budget
 * (one cheap probe per term); an index no larger than the budget needs no
 * count.
 */
export async function boundedFtsQuery(
  db: DatabaseSync,
  terms: readonly string[],
  shape: { clause: (term: string) => string; matches: (term: string) => string },
  budget: number,
  slice: CooperativeSlice
): Promise<string> {
  const { maxId } = db.prepare("SELECT MAX(id) AS maxId FROM project_knowledge_chunks").get() as {
    maxId: number | null;
  };
  if ((maxId ?? 0) <= budget) return terms.map(shape.clause).join(" OR ");
  const probe = db.prepare(
    "SELECT COUNT(*) AS n FROM (SELECT 1 FROM project_knowledge_fts WHERE project_knowledge_fts MATCH ? LIMIT ?)"
  );
  const counted: Array<{ term: string; matches: number }> = [];
  for (const term of terms) {
    const { n } = probe.get(shape.matches(term), budget + 1) as { n: number };
    counted.push({ term, matches: n });
    if (slice.expired(STEPS_PER_CLOCK_READ)) await slice.yield();
  }
  counted.sort((a, b) => a.matches - b.matches);
  const kept = new Set<string>();
  let total = 0;
  for (const { term, matches } of counted) {
    if (total + matches > budget) break;
    total += matches;
    kept.add(term);
  }
  if (kept.size === 0 && counted.length > 0) {
    kept.add(await rarestOfCommonTerms(probe, shape, counted, budget, slice));
  }
  return terms
    .filter((term) => kept.has(term))
    .map(shape.clause)
    .join(" OR ");
}

/**
 * Counts capped at the budget cannot tell common terms apart, so they are
 * counted again under a wider cap; terms still tied keep the query's order.
 */
async function rarestOfCommonTerms(
  probe: StatementSync,
  shape: { matches(term: string): string },
  counted: ReadonlyArray<{ term: string }>,
  budget: number,
  slice: CooperativeSlice
): Promise<string> {
  const cap = budget * COMMON_TERM_RECOUNT_FACTOR;
  let rarest = counted[0]!.term;
  let fewest = Infinity;
  for (const { term } of counted) {
    const { n } = probe.get(shape.matches(term), cap) as { n: number };
    if (n < fewest) {
      fewest = n;
      rarest = term;
    }
    if (slice.expired(STEPS_PER_CLOCK_READ)) await slice.yield();
  }
  return rarest;
}

/**
 * Ranked ids looked up per statement, in rank order, until the page is full.
 * @provenance design
 */
const HYDRATE_BATCH = 128;

/** Chunks of an FTS query best first; the filter and the lookup touch only as many ids as the page needs. */
async function rankedChunks(
  db: DatabaseSync,
  ftsQuery: string,
  limit: number,
  filter: KnowledgeSearchFilter,
  slice: CooperativeSlice
): Promise<ProjectKnowledgeSearchResult[]> {
  const ranked = rowsOf<{ id: number; rank: number }>(
    db.prepare(
      `SELECT rowid AS id, bm25(project_knowledge_fts) AS rank
       FROM project_knowledge_fts WHERE project_knowledge_fts MATCH ? ORDER BY rank ASC`
    ),
    ftsQuery
  );
  const where = filterSql(filter, "c");
  const fetch = db.prepare(
    `SELECT ${CHUNK_COLUMNS} FROM project_knowledge_chunks c
     WHERE c.id IN (SELECT value FROM json_each(?)) AND ${where.sql}`
  );
  const out: ProjectKnowledgeSearchResult[] = [];
  for (let at = 0; at < ranked.length && out.length < limit; at += HYDRATE_BATCH) {
    const batch = ranked.slice(at, at + HYDRATE_BATCH);
    const rows = new Map(
      rowsOf<ChunkRecord>(fetch, JSON.stringify(batch.map((hit) => hit.id)), ...where.params).map(
        (row) => [row.id, row]
      )
    );
    for (const hit of batch) {
      const row = rows.get(hit.id);
      if (row && out.length < limit) out.push(toResult(row, Math.abs(hit.rank)));
    }
    if (slice.expired(STEPS_PER_CLOCK_READ)) await slice.yield();
  }
  return out;
}

/** Word FTS (bm25 over path / title / text): exact terms plus prefix forms for longer ones. */
export async function searchWordFts(
  db: DatabaseSync,
  query: string,
  limit: number,
  filter: KnowledgeSearchFilter,
  options: LaneOptions = {}
): Promise<ProjectKnowledgeSearchResult[]> {
  const terms = normalizeTerms(query);
  if (terms.length === 0) return [];
  const slice = options.slice ?? new CooperativeSlice();
  try {
    const ftsQuery = await boundedFtsQuery(
      db,
      terms,
      { clause: wordFtsClause, matches: wordFtsMatches },
      options.postingBudget ?? WORD_POSTING_BUDGET,
      slice
    );
    return ftsQuery ? await rankedChunks(db, ftsQuery, limit, filter, slice) : [];
  } catch (error) {
    // FTS syntax is strict; user queries are not.
    console.warn(`[project-knowledge] FTS query failed: ${unknownErrorMessage(error)}`);
    return [];
  }
}

/**
 * Feedback lane (pseudo-relevance feedback on names): the words in the file
 * names of the first pass's best files, searched again. People name files
 * after the supplier, person or project they concern, and BM25 weighs a name
 * the folder rarely uses far above a common word — so a file that shares one
 * with a hit (a correction, a reply, an attachment) surfaces even when its own
 * text does not match the request. Only files outside the source set enter:
 * the lane adds candidates, it never re-scores its sources.
 */
export async function searchNameFeedback(
  db: DatabaseSync,
  firstPass: readonly ProjectKnowledgeSearchResult[],
  limit: number,
  filter: KnowledgeSearchFilter,
  options: LaneOptions = {}
): Promise<ProjectKnowledgeSearchResult[]> {
  const sources = [...new Set(firstPass.map((hit) => hit.path))].slice(0, FEEDBACK_SOURCE_FILES);
  const terms = [...new Set(sources.flatMap(fileNameTerms))];
  if (terms.length === 0) return [];
  const slice = options.slice ?? new CooperativeSlice();
  try {
    const ftsQuery = await boundedFtsQuery(
      db,
      terms,
      { clause: ftsQuote, matches: ftsQuote },
      options.postingBudget ?? WORD_POSTING_BUDGET,
      slice
    );
    if (!ftsQuery) return [];
    const seen = new Set(sources);
    return (await rankedChunks(db, ftsQuery, limit, filter, slice)).filter(
      (hit) => !seen.has(hit.path)
    );
  } catch (error) {
    // A file name the FTS grammar rejects costs this lane, never the search.
    console.warn(`[project-knowledge] feedback lane skipped: ${unknownErrorMessage(error)}`);
    return [];
  }
}

/**
 * Runs `step(from, to)` over ascending chunk-id windows until it returns true.
 * A window's width follows how long the last one took, so a sparse id space
 * (many deleted chunks) and a dense one both cost about {@link WINDOW_TARGET_MS}
 * per statement; the loop yields between windows.
 */
async function scanChunkWindows(
  db: DatabaseSync,
  slice: CooperativeSlice,
  step: (from: number, to: number) => boolean
): Promise<void> {
  const { lo, hi } = db
    .prepare("SELECT MIN(id) AS lo, MAX(id) AS hi FROM project_knowledge_chunks")
    .get() as { lo: number | null; hi: number | null };
  if (lo === null || hi === null) return;
  let width = INITIAL_WINDOW_IDS;
  let from = lo;
  while (from <= hi) {
    const startedAt = performance.now();
    if (step(from, from + width)) return;
    const took = performance.now() - startedAt;
    from += width;
    if (took < WINDOW_TARGET_MS / 2) width = Math.min(width * 2, MAX_WINDOW_IDS);
    else if (took > WINDOW_TARGET_MS * 1.5) width = Math.max(Math.floor(width / 2), MIN_WINDOW_IDS);
    if (slice.expired(STEPS_PER_CLOCK_READ)) await slice.yield();
  }
}

/**
 * Substring lane for words of unspaced scripts. `unicode61` indexes a whole
 * Chinese / Japanese / Thai clause as one token and the trigram lane needs
 * three characters, so two-character words (認証, 深色) are only findable as
 * substrings. Score = number of the query's words a chunk contains.
 */
export async function searchUnspacedWords(
  db: DatabaseSync,
  query: string,
  limit: number,
  filter: KnowledgeSearchFilter,
  options: LaneOptions = {}
): Promise<ProjectKnowledgeSearchResult[]> {
  const terms = normalizeTerms(query).filter(isUnspacedScriptWord);
  if (terms.length === 0) return [];
  const where = filterSql(filter, "c");
  const anyTerm = terms.map(() => "c.text LIKE ? ESCAPE '\\' OR c.title LIKE ? ESCAPE '\\'");
  const likes = terms.flatMap((term) => [`%${escapeLike(term)}%`, `%${escapeLike(term)}%`]);
  const select = db.prepare(
    `SELECT ${CHUNK_COLUMNS}
     FROM project_knowledge_chunks c
     WHERE (${anyTerm.join(" OR ")}) AND ${where.sql} AND c.id >= ? AND c.id < ?
     LIMIT ?`
  );
  const wanted = limit * 4;
  const rows: ChunkRecord[] = [];
  await scanChunkWindows(db, options.slice ?? new CooperativeSlice(), (from, to) => {
    rows.push(
      ...rowsOf<ChunkRecord>(select, ...likes, ...where.params, from, to, wanted - rows.length)
    );
    return rows.length >= wanted;
  });
  return rows
    .map((row) => {
      const haystack = `${row.title}\n${row.text}`.toLowerCase();
      return { row, score: terms.filter((term) => haystack.includes(term)).length };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ row, score }) => toResult(row, score));
}

/**
 * The query as a substring of a chunk's title, path or text, newest first —
 * the last resort when no other lane found anything. A full scan, so it runs
 * in windows.
 */
export async function searchSubstring(
  db: DatabaseSync,
  query: string,
  limit: number,
  filter: KnowledgeSearchFilter,
  options: LaneOptions = {}
): Promise<ProjectKnowledgeSearchResult[]> {
  const like = `%${escapeLike(query)}%`;
  const where = filterSql(filter, "c");
  const select = db.prepare(
    `SELECT ${CHUNK_COLUMNS}, c.indexed_at AS indexed_at
     FROM project_knowledge_chunks c
     WHERE (c.title LIKE ? ESCAPE '\\' OR c.path LIKE ? ESCAPE '\\' OR c.text LIKE ? ESCAPE '\\')
       AND ${where.sql} AND c.id >= ? AND c.id < ?
     ORDER BY c.indexed_at DESC
     LIMIT ?`
  );
  let newest: Array<ChunkRecord & { indexed_at: number }> = [];
  await scanChunkWindows(db, options.slice ?? new CooperativeSlice(), (from, to) => {
    const found = rowsOf<ChunkRecord & { indexed_at: number }>(
      select,
      like,
      like,
      like,
      ...where.params,
      from,
      to,
      limit
    );
    newest = [...newest, ...found].sort((a, b) => b.indexed_at - a.indexed_at).slice(0, limit);
    return false;
  });
  return newest.map((row, index) => toResult(row, 1 / (index + 1)));
}
