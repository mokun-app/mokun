/**
 * Goal-directed passage selection for one page read.
 *
 * Keeping only the head of a page (the first 14k chars for the digest, 6k for
 * the raw fallback) would stop a "deep" read at the introduction of a report,
 * paper or long article, whose answer sits anywhere but there. This selects, within a char budget, the passages that best
 * match the reading goal (BM25 over paragraph chunks, scored against the
 * goal's terms), keeps the page head for orientation, and returns them in
 * document order with explicit gap markers — the reader always knows the text
 * is a selection.
 *
 * Lexical first: the ranking needs no model and the goal is written by the model in the page's working
 * vocabulary. Terms are ICU words (`segmentWords`), so Japanese / Chinese / Thai pages are scored word by
 * word, not as one whole-clause token. Where a local embedder answers in time, `semanticPassageScores`
 * adds a second ranking over the same chunks and the two are fused; a goal without usable terms (or a page
 * where nothing matches) degrades to the head, as before.
 *
 * Every size here (chunk target, head share, the caller's budget) is in
 * Latin-character equivalents of token cost, and every cut lands on a grapheme
 * boundary, so a Japanese page fills the same token budget as an English one.
 */

import { cosineSimilarity } from "../../embeddings/contrastive-match.js";
import type { EmbeddingProvider } from "../../embeddings/embedding-provider.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { failOpenBounds, withLearnedDeadline } from "../../utils/deadline.js";
import { opClass } from "../../utils/learned-deadline.js";
import {
  isSearchableWord,
  latinEquivalentCutIndex,
  latinEquivalentLength,
  segmentWords,
  splitSentences
} from "../../utils/text-segmentation.js";

/**
 * Latin-character equivalents. Calibrated on `embeddings/calibration/packs-web-passages.ts`
 * (168 invented pages in seven languages and four shapes, one answer sentence each; recall of that
 * sentence at budgets 800 / 1_500 / 6_000 / 14_000, tune | held-out, 84 pages each): chunk 700 keeps
 * 22/35/70/83 | 24/39/72/82, 900 keeps 16/27/68/83 | 27/33/65/83, 500 keeps 27/41/78/83 |
 * 34/51/75/83 (900 and 500 measured before chunk 0 competed). Whole-paragraph survival at 14_000 is
 * 42/42 | 41/42 at 700 and 900 but 31/42 | 33/42 at 500, which splits long paragraphs, so 700 is the
 * smallest size that gives up no context.
 * @provenance calibrated
 */
const TARGET_CHUNK_CHARS = 700;
/**
 * Share of the budget kept for the page head, the opening context every read keeps even when the goal
 * never matches it. Chunk 0 also competes with the other chunks and, when it ranks, is taken whole. On
 * 84 more pages with the answer in the first paragraph, past the head slice, recall at the four budgets
 * is 12/16/38/42 | 8/24/40/42 at 0.2 (1/9/38/42 | 2/15/36/42 when chunk 0 was never ranked), 12/15/33/42 |
 * 7/14/35/42 at 0.1 and 12/20/42/42 | 17/24/42/42 at 0.3; on the 168 grid pages 0.1 / 0.2 / 0.3 keep
 * 23/38/71/83, 22/35/70/83, 22/32/70/83 (tune) and 25/41/72/82, 24/39/72/82, 22/37/72/82 (held-out).
 * Summed over every page and budget 0.3 keeps 12 more answers than 0.2 and 26 more than 0.1, but costs 3-6
 * grid pages at 1_500 and 2 at 800 held-out, so 0.2 stays.
 * @provenance calibrated
 */
const HEAD_SHARE = 0.2;
/**
 * Latin-character equivalents; 1_500 to 3_000 select identically on the pack, 1_000 loses 3 pages of the
 * first-paragraph set at 6_000 and 500 loses 5.
 * @provenance calibrated
 */
const HEAD_MAX_CHARS = 1_500;
/**
 * Latin-character equivalents; a chunk or table header needs more room than this to be worth a gap marker.
 * 100 to 300 select identically on the pack.
 * @provenance calibrated
 */
const MIN_PASSAGE_ROOM = 200;
/**
 * Okapi BM25 defaults (Robertson & Zaragoza 2009; Lucene's `BM25Similarity`, whose idf form `bm25Scores` uses).
 * @provenance external
 */
const BM25_K1 = 1.2;
// @provenance external
const BM25_B = 0.75;
export const PASSAGE_GAP_MARKER = "[…]";
/** Reciprocal-rank constant of the fusion (Cormack et al. 2009; the repo's `sortByRrf`). @provenance external */
const FUSION_RANK_K = 60;
/**
 * Weight of the lexical ranking in the fusion; the embedding ranking takes the rest. On the web-passage pack
 * (answer sentence + answer-in-first-paragraph, 126 cases per split, fused at budgets 4_500 / 5_000 / 8_000,
 * tune) weights 0.2 / 0.3 / 0.4 keep 111 / 108 / 107, 114 / 112 / 110 and 124 / 123 / 123; embedding alone keeps
 * 107 / 114 / 118 at 4_000 / 5_000 / 6_000 against 106 / 111 / 117 at 0.3, and lexical alone 92 / 98 / 108 at
 * 4_000 / 5_000 / 6_000. The lexical share stays for exact identifiers and numbers an embedding blurs.
 * @provenance calibrated
 */
const LEXICAL_FUSION_WEIGHT = 0.2;
/**
 * Pages with more chunks than this keep the lexical ranking: one embed batch must fit the learned deadline
 * (57 chunks of the pack's ~700-char passages embed in 1.7 s on WebGPU, 3.3 s for 70 on CPU).
 * @provenance cap
 */
const MAX_EMBEDDED_CHUNKS = 160;
/**
 * Prior deadline of the passage embed batch until its class has latency samples: a cold model loads in 3.2 s
 * and then embeds a page's chunks in under 2 s; past it the read falls back to the lexical ranking.
 * @provenance prior
 */
const PASSAGE_EMBED_DEADLINE_MS = 4_000;

interface Chunk {
  index: number;
  text: string;
  terms: Map<string, number>;
  length: number;
  /** Header + separator line of the markdown table this chunk continues, when it opens mid-table. */
  tableHeader?: string;
}

const PART_JOIN = "\n\n";

/** Lower-cased searchable words (ICU segmentation, any script) — the lexical terms of a text. */
export function lexicalTerms(text: string): string[] {
  return segmentWords(text.toLowerCase().normalize("NFKC")).filter(isSearchableWord);
}

function termCounts(text: string): { terms: Map<string, number>; length: number } {
  const terms = new Map<string, number>();
  const list = lexicalTerms(text);
  for (const term of list) terms.set(term, (terms.get(term) ?? 0) + 1);
  return { terms, length: list.length };
}

/** The longest grapheme-safe prefix of `text` within `budget` Latin-character equivalents. */
function budgetPrefix(text: string, budget: number): string {
  return text.slice(0, latinEquivalentCutIndex(text, budget));
}

/** Split a block far over the chunk size on line, then sentence, then grapheme boundaries. */
function splitOversized(block: string): string[] {
  if (latinEquivalentLength(block) <= TARGET_CHUNK_CHARS * 2) return [block];
  const pieces: string[] = [];
  let current = "";
  const units = block.includes("\n") ? block.split("\n") : splitSentences(block);
  for (const unit of units) {
    const unitSize = latinEquivalentLength(unit);
    if (unitSize > TARGET_CHUNK_CHARS * 2) {
      if (current) pieces.push(current);
      current = "";
      for (let rest = unit; rest;) {
        // A single grapheme beyond the budget stays whole.
        const piece = budgetPrefix(rest, TARGET_CHUNK_CHARS) || rest;
        pieces.push(piece);
        rest = rest.slice(piece.length);
      }
      continue;
    }
    if (current && latinEquivalentLength(current) + unitSize + 1 > TARGET_CHUNK_CHARS) {
      pieces.push(current);
      current = unit;
    } else {
      current = current ? `${current}\n${unit}` : unit;
    }
  }
  if (current) pieces.push(current);
  return pieces;
}

const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_SEPARATOR = /^\s*\|(?:\s*:?-+:?\s*\|)+\s*$/;

/**
 * Per piece: the table header it continues when it opens mid-table, else undefined. A row picked from
 * the middle of a table is unreadable without its column names. On the pack's 21 tables per split the
 * answer row arrives with its header lines in 7/9/15/20 | 9/13/15/19 cases at the four budgets
 * (6/7/13/20 | 6/10/15/19 without).
 */
function inheritedTableHeaders(pieces: string[]): (string | undefined)[] {
  let header: string | undefined;
  return pieces.map((piece) => {
    const lines = piece.split("\n");
    const opensMidTable = TABLE_ROW.test(lines[0]!) && !TABLE_SEPARATOR.test(lines[1] ?? "");
    const inherited = opensMidTable ? header : undefined;
    const separator = lines.findLastIndex(
      (line, at) => at > 0 && TABLE_SEPARATOR.test(line) && TABLE_ROW.test(lines[at - 1]!)
    );
    if (separator > 0) header = `${lines[separator - 1]}\n${lines[separator]}`;
    else if (!TABLE_ROW.test(lines.at(-1)!)) header = undefined;
    return inherited;
  });
}

/** Paragraph blocks merged up to ~TARGET_CHUNK_CHARS; a heading stays with its body. */
function chunkPage(content: string): Chunk[] {
  const blocks = content
    .split(/\n{2,}/)
    .filter((block) => block.trim().length > 0)
    .flatMap(splitOversized);
  const headers = inheritedTableHeaders(blocks);
  const merged: { text: string; tableHeader?: string }[] = [];
  let current = "";
  let currentSize = 0;
  let currentHeader: string | undefined;
  const flush = (): void => {
    merged.push({ text: current, ...(currentHeader ? { tableHeader: currentHeader } : {}) });
  };
  blocks.forEach((block, at) => {
    const blockSize = latinEquivalentLength(block);
    const currentIsHeading = /^#{1,6}\s[^\n]*$/.test(current);
    if (current && !currentIsHeading && currentSize + blockSize + 2 > TARGET_CHUNK_CHARS) {
      flush();
      current = block;
      currentSize = blockSize;
      currentHeader = headers[at];
    } else {
      if (!current) currentHeader = headers[at];
      currentSize += current ? blockSize + 2 : blockSize;
      current = current ? `${current}${PART_JOIN}${block}` : block;
    }
  });
  if (current) flush();
  return merged.map((entry, index) => ({ index, ...entry, ...termCounts(entry.text) }));
}

function bm25Scores(chunks: Chunk[], queryTerms: string[]): number[] {
  const avgLength =
    chunks.reduce((sum, chunk) => sum + chunk.length, 0) / Math.max(1, chunks.length);
  const docFrequency = new Map<string, number>();
  for (const term of queryTerms) {
    docFrequency.set(term, chunks.filter((chunk) => chunk.terms.has(term)).length);
  }
  return chunks.map((chunk) => {
    let score = 0;
    for (const term of queryTerms) {
      const tf = chunk.terms.get(term) ?? 0;
      if (tf === 0) continue;
      const df = docFrequency.get(term) ?? 0;
      const idf = Math.log(1 + (chunks.length - df + 0.5) / (df + 0.5));
      score +=
        (idf * tf * (BM25_K1 + 1)) /
        (tf + BM25_K1 * (1 - BM25_B + (BM25_B * chunk.length) / Math.max(1, avgLength)));
    }
    return score;
  });
}

interface Pick {
  text: string;
  /** Table header line pair shown above `text`, unless the previous chunk is shown too. */
  tableHeader?: string;
}

/**
 * Chunk 0 always contributes its head slice; it also competes with the others, and when it ranks
 * the slice grows to as much of the whole chunk as the budget allows.
 */
function pickPassages(chunks: Chunk[], scores: number[], limit: number, headBudget: number) {
  const gapCost = latinEquivalentLength(PASSAGE_GAP_MARKER) + 2 * PART_JOIN.length;
  const picks = new Map<number, Pick>();
  const head = budgetPrefix(chunks[0]!.text, headBudget);
  picks.set(0, { text: head });
  let used = latinEquivalentLength(head);

  const ranked = chunks
    .filter((chunk) => scores[chunk.index]! > 0)
    .sort((a, b) => scores[b.index]! - scores[a.index]! || a.index - b.index);
  for (const chunk of ranked) {
    if (chunk.index === 0) {
      if (limit - used <= MIN_PASSAGE_ROOM) break;
      const text = budgetPrefix(chunk.text, limit - used + latinEquivalentLength(head));
      used += latinEquivalentLength(text) - latinEquivalentLength(head);
      picks.set(0, { text });
      continue;
    }
    let room = limit - used - gapCost;
    if (room <= MIN_PASSAGE_ROOM) break;
    const headerCost = chunk.tableHeader ? latinEquivalentLength(chunk.tableHeader) + 1 : 0;
    const showHeader =
      headerCost > 0 && !picks.has(chunk.index - 1) && room - headerCost > MIN_PASSAGE_ROOM;
    if (showHeader) room -= headerCost;
    const text = budgetPrefix(chunk.text, room);
    picks.set(chunk.index, { text, ...(showHeader ? { tableHeader: chunk.tableHeader } : {}) });
    used += latinEquivalentLength(text) + gapCost + (showHeader ? headerCost : 0);
  }
  return picks;
}

/** The part of an embedding provider the passage ranking needs. */
export type PassageEmbedder = { embed: EmbeddingProvider["embed"] };

/** Cosine of each chunk of one page against the goal; chunk order, so valid only for that page. */
export interface SemanticPassageScores {
  scores: number[];
}

/** Chunk texts, goal as query, in one embed call per kind; null when the provider is cold, slow or fails. */
export async function semanticPassageScores(
  content: string,
  goal: string,
  provider: PassageEmbedder
): Promise<SemanticPassageScores | null> {
  const chunks = chunkPage(content);
  if (chunks.length <= 1 || chunks.length > MAX_EMBEDDED_CHUNKS || !goal.trim()) return null;
  try {
    const vectors = await withLearnedDeadline(
      opClass("embed", "web-passages"),
      failOpenBounds(PASSAGE_EMBED_DEADLINE_MS),
      () =>
        Promise.all([
          provider.embed([goal], "query", { lane: "interactive" }),
          provider.embed(
            chunks.map((chunk) => chunk.text),
            "document",
            { lane: "interactive" }
          )
        ]),
      null
    );
    const query = vectors?.[0][0];
    const docs = vectors?.[1];
    if (!query?.length || !docs || docs.length !== chunks.length) return null;
    if (docs.some((vector) => vector.length === 0)) return null;
    return { scores: docs.map((vector) => cosineSimilarity(query, vector)) };
  } catch (error) {
    noteSuppressedError("web-passage-select.embed", error, "best-effort");
    return null;
  }
}

/** 1-based rank per chunk among those with a positive score (0 = unranked); ties keep document order. */
function rankOf(scores: number[]): number[] {
  const order = scores
    .map((score, index) => ({ score, index }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index);
  const ranks = scores.map(() => 0);
  order.forEach((entry, at) => (ranks[entry.index] = at + 1));
  return ranks;
}

/** Weighted reciprocal-rank fusion; a chunk ranked by neither scores 0. */
function fuseScores(lexical: number[], semantic: number[]): number[] {
  const lexRank = rankOf(lexical);
  const semRank = rankOf(semantic);
  return lexical.map(
    (_, at) =>
      (lexRank[at]! > 0 ? LEXICAL_FUSION_WEIGHT / (FUSION_RANK_K + lexRank[at]!) : 0) +
      (semRank[at]! > 0 ? (1 - LEXICAL_FUSION_WEIGHT) / (FUSION_RANK_K + semRank[at]!) : 0)
  );
}

/**
 * The goal-relevant passages of `content` within `maxChars` Latin-character
 * equivalents (document order, gaps marked). Content that already fits is
 * returned unchanged. `semantic` (from {@link semanticPassageScores} for the
 * same content and goal) fuses the lexical ranking with the embedding one;
 * without it the lexical ranking decides alone.
 */
export function selectGoalPassages(
  content: string,
  goal: string,
  maxChars: number,
  semantic?: SemanticPassageScores | null
): string {
  if (latinEquivalentLength(content) <= maxChars) return content;
  const queryTerms = Array.from(new Set(lexicalTerms(goal)));
  const chunks = chunkPage(content);
  if (chunks.length <= 1) return budgetPrefix(content, maxChars);
  const lexical = queryTerms.length > 0 ? bm25Scores(chunks, queryTerms) : chunks.map(() => 0);
  const semanticScores = semantic?.scores.length === chunks.length ? semantic.scores : null;
  const scores = semanticScores ? fuseScores(lexical, semanticScores) : lexical;
  if (scores.every((score) => score === 0)) return budgetPrefix(content, maxChars);

  const headBudget = Math.min(HEAD_MAX_CHARS, Math.floor(maxChars * HEAD_SHARE));
  // The trailing gap marker is reserved up front so the joined text never exceeds the budget.
  const limit = maxChars - latinEquivalentLength(PASSAGE_GAP_MARKER) - PART_JOIN.length;
  const picks = pickPassages(chunks, scores, limit, headBudget);

  const parts: string[] = [];
  let previous = -1;
  for (const [index, pick] of Array.from(picks.entries()).sort((a, b) => a[0] - b[0])) {
    if (index !== previous + 1) parts.push(PASSAGE_GAP_MARKER);
    const showHeader = pick.tableHeader !== undefined && index !== previous + 1;
    parts.push(showHeader ? `${pick.tableHeader}\n${pick.text}` : pick.text);
    previous = index;
  }
  if (previous < chunks.length - 1) parts.push(PASSAGE_GAP_MARKER);
  return parts.join(PART_JOIN);
}
