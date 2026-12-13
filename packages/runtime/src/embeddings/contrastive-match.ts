/**
 * Contrastive embedding match — query vs labeled prototypes vs anti-examples.
 *
 * Owner for “does this user text look like class X more than like plain chat /
 * polish / smalltalk?” The act-class overlay (commit/verify views) calls this.
 * Do not mint a parallel cosine/margin helper.
 *
 * EmbeddingGemma is asymmetric: prototypes and anti-examples are *documents*,
 * the user message is a *query*. Mixing both as documents silently tanks scores.
 *
 * Margins: floor 0.35 / margin over anti 0.04 are calibrated and confirmed by
 * live Gemma runs (numbers next to the constants). Scripts:
 * `npx tsx packages/runtime/src/embeddings/calibrate-contrastive-intent.ts`,
 * `npx tsx packages/runtime/src/embeddings/calibration/run-threshold-calibration.ts`
 */

import type { EmbeddingKind } from "./embedding-provider.js";
import { graphemeCutIndex, latinEquivalentLength } from "../utils/text-segmentation.js";

export type ContrastiveEmbedFn = (
  texts: string[],
  kind?: EmbeddingKind
) => Promise<number[][] | null>;

export interface ContrastiveLabeledExample<L extends string> {
  label: L;
  text: string;
}

export interface ContrastiveMatchOptions<L extends string> {
  query: string;
  labeled: readonly ContrastiveLabeledExample<L>[];
  antiExamples: readonly string[];
  embed: ContrastiveEmbedFn;
  /** Queries shorter than this are greetings — skip the model. */
  minQueryChars?: number;
  minSimilarity?: number;
  marginOverAnti?: number;
}

export interface ContrastiveMatchResult<L extends string> {
  label: L | null;
  score: number;
  antiScore: number;
}

export interface ContrastiveRankedMatch<L extends string> {
  label: L;
  score: number;
}

export interface ContrastiveMatchesResult<L extends string> {
  matches: ContrastiveRankedMatch<L>[];
  bestScore: number;
  antiScore: number;
  /**
   * Every label's best prototype score, ranked, before the floor / anti
   * filter. Lets a caller contrast two labels (e.g. feature vs defect) without
   * minting a second cosine helper.
   */
  labelScores: ContrastiveRankedMatch<L>[];
}

/** Live EmbeddingGemma 2 (q4) runs, 2026-10-07. `calibrate-contrastive-intent.ts`:
 * until-done query→document 0.796–0.863, margin over OmniTool/plain-chat
 * anti 0.101–0.188 (14 languages); bug_report JA 0.772 / 0.100, FR "Ça plante
 * et le texte est illisible" 0.660 / −0.006 (below the margin: fails open to
 * the lexical class; EmbeddingGemma-300m had 0.050). Sniff + act views
 * (`calibration/run-threshold-calibration.ts`, tune rows): at 0.04 the
 * sniffers fire on 16/19 requests and 6/105 non-requests (300m: 16/19, 11/105),
 * until_done / ask on 8/8 (300m: 6/8); 0.05 would drop until_done / ask to
 * 6/8. EmbeddingGemma 2 scores sit high (unrelated text ≈ 0.6), so the floor
 * is a backstop and the anti margin is the gate. Label-vs-label contrasts
 * (feature vs defect) live with their caller (`task-harness-semantic.ts`).
 * @provenance calibrated
 */
export const CONTRASTIVE_MIN_SIMILARITY = 0.35;
export const CONTRASTIVE_MARGIN_OVER_ANTI = 0.04; // @provenance calibrated
/** Greeting floor for views that can fire on chat acknowledgements ("wait" →
 * until_done), in {@link contrastiveQueryLength} units. A view may pass a lower
 * `minQueryChars` only with its own Gemma calibration on short plain chat (see
 * `ACT_CLASS_BUG_VIEW_MIN_QUERY_CHARS`). */
export const CONTRASTIVE_MIN_QUERY_CHARS = 18;

/**
 * Query length for every `minQueryChars` floor: Latin-character equivalents
 * (`latinEquivalentLength`), so one floor means the same amount of request in
 * every script. Raw `.length` dropped whole CJK / Hangul requests — measured
 * on EmbeddingGemma 2: "这个函数是做什么的？" (10 chars, ask +0.113),
 * "全部終わるまで続けて" (10, until_done +0.087), "이 함수는 뭐 하는 거야?" (14,
 * ask +0.098) never reached a view their English twins reach. Acknowledgements
 * that now pass the floor score like their twins ("ちょっと待って" +0.040 =
 * "wait a moment please" +0.040); 25 of 27 measured short acks in seven
 * non-Latin scripts move no view either way.
 */
export function contrastiveQueryLength(query: string): number {
  return latinEquivalentLength(query);
}
export const CONTRASTIVE_MAX_QUERY_CHARS = 2_000; // @provenance cap

/** Cosine of two vectors; 0 for empty, zero-norm or differently sized vectors (they come from different models). */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    normA += a[i]! * a[i]!;
    normB += b[i]! * b[i]!;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * `vector` scaled to unit length, or null when it has no direction (empty,
 * zero or non-finite). Normalize once, then compare many pairs with
 * {@link unitDot}.
 */
export function unitVector(vector: readonly number[]): Float32Array | null {
  let norm = 0;
  for (const value of vector) norm += value * value;
  if (!(norm > 0) || !Number.isFinite(norm)) return null;
  const scale = 1 / Math.sqrt(norm);
  const unit = new Float32Array(vector.length);
  for (let i = 0; i < vector.length; i++) unit[i] = vector[i]! * scale;
  return unit;
}

/** Cosine of two {@link unitVector}s; vectors of different lengths share no direction (0). */
export function unitDot(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) return 0;
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i]! * b[i]!;
  return dot;
}

/** Per embed function (one provider / model): a document vector per prototype text. */
const prototypeCache = new WeakMap<ContrastiveEmbedFn, Map<string, Promise<number[] | null>>>();

/**
 * Document vectors of `texts`, one cached entry per text, so views that share
 * anti-examples (and concurrent views) embed each text once. Only the texts no
 * view has asked for yet go to the embed function, in one call. A failed call
 * is never remembered; any missing vector makes the whole answer null.
 */
async function cachedDocumentEmbeddings(
  embed: ContrastiveEmbedFn,
  texts: readonly string[]
): Promise<number[][] | null> {
  let byText = prototypeCache.get(embed);
  if (!byText) {
    byText = new Map();
    prototypeCache.set(embed, byText);
  }
  const cache = byText;
  const missing = [...new Set(texts)].filter((text) => !cache.has(text));
  if (missing.length > 0) {
    const batch = embed(missing, "document").then(
      (vectors) => (vectors && vectors.length === missing.length ? vectors : null),
      () => null
    );
    missing.forEach((text, index) => {
      const entry: Promise<number[] | null> = batch.then((vectors) => {
        const vector = vectors?.[index] ?? null;
        if (!vector && cache.get(text) === entry) cache.delete(text);
        return vector;
      });
      cache.set(text, entry);
    });
  }
  const vectors = await Promise.all(texts.map((text) => cache.get(text) ?? Promise.resolve(null)));
  return vectors.every((vector): vector is number[] => vector !== null) ? vectors : null;
}

/**
 * One submit asks several views about the same text; the newest few cover it.
 * @provenance cap
 */
const QUERY_CACHE_LIMIT = 24;
const queryCache = new WeakMap<ContrastiveEmbedFn, Map<string, Promise<number[] | undefined>>>();

/**
 * The query vector of `text`, embedded once per embed function (which stands for
 * one provider / model) and shared by every view and concurrent caller. A failed
 * or empty embedding is never remembered. Least recently used text goes first.
 */
function cachedQueryEmbedding(
  embed: ContrastiveEmbedFn,
  text: string
): Promise<number[] | undefined> {
  let byText = queryCache.get(embed);
  if (!byText) {
    byText = new Map();
    queryCache.set(embed, byText);
  }
  const cached = byText.get(text);
  if (cached) {
    byText.delete(text);
    byText.set(text, cached);
    return cached;
  }
  const forget = (): void => {
    byText.delete(text);
  };
  const pending = embed([text], "query").then(
    (vectors) => {
      const vector = vectors?.[0];
      if (!vector?.length) forget();
      return vector;
    },
    (error: unknown) => {
      forget();
      throw error;
    }
  );
  byText.set(text, pending);
  if (byText.size > QUERY_CACHE_LIMIT) byText.delete(byText.keys().next().value!);
  return pending;
}

/**
 * The floor / anti-margin filter over ranked label scores. Pure, so recorded
 * real-model scores (calibration snapshots) replay through the same rule.
 */
export function contrastiveMatchesFromScores<L extends string>(
  rankedLabelScores: readonly ContrastiveRankedMatch<L>[],
  antiScore: number,
  thresholds: { minSimilarity?: number; marginOverAnti?: number } = {},
  maxLabels = 1
): ContrastiveRankedMatch<L>[] {
  const minSim = thresholds.minSimilarity ?? CONTRASTIVE_MIN_SIMILARITY;
  const margin = thresholds.marginOverAnti ?? CONTRASTIVE_MARGIN_OVER_ANTI;
  return [...rankedLabelScores]
    .sort((a, b) => b.score - a.score)
    .filter(({ score }) => score >= minSim && score - antiScore >= margin)
    .slice(0, Math.max(0, Math.floor(maxLabels)));
}

/**
 * Best distinct labels that clear the similarity floor *and* beat the
 * strongest anti-example by `marginOverAnti`. Multiple prototypes for one
 * label collapse to that label's strongest score. Never throws.
 */
export async function matchContrastiveIntents<L extends string>(
  options: ContrastiveMatchOptions<L>,
  maxLabels: number
): Promise<ContrastiveMatchesResult<L>> {
  const minChars = options.minQueryChars ?? CONTRASTIVE_MIN_QUERY_CHARS;
  const minSim = options.minSimilarity ?? CONTRASTIVE_MIN_SIMILARITY;
  const margin = options.marginOverAnti ?? CONTRASTIVE_MARGIN_OVER_ANTI;
  const query = options.query.replace(/\s+/g, " ").trim();
  const limit = Math.max(0, Math.floor(maxLabels));
  const empty = { matches: [], bestScore: -1, antiScore: -1, labelScores: [] };
  if (contrastiveQueryLength(query) < minChars || options.labeled.length === 0 || limit === 0) {
    return empty;
  }

  try {
    const docTexts = [...options.labeled.map((example) => example.text), ...options.antiExamples];
    const [documents, queryVector] = await Promise.all([
      cachedDocumentEmbeddings(options.embed, docTexts),
      cachedQueryEmbedding(
        options.embed,
        query.slice(0, graphemeCutIndex(query, CONTRASTIVE_MAX_QUERY_CHARS))
      )
    ]);
    if (!documents || documents.length !== docTexts.length) {
      return empty;
    }
    if (!queryVector || queryVector.length === 0) {
      return empty;
    }

    const scoresByLabel = new Map<L, number>();
    for (let i = 0; i < options.labeled.length; i++) {
      const vector = documents[i];
      if (!vector?.length) continue;
      const score = cosineSimilarity(queryVector, vector);
      const label = options.labeled[i]!.label;
      if (score > (scoresByLabel.get(label) ?? -1)) {
        scoresByLabel.set(label, score);
      }
    }

    let antiScore = -1;
    for (let i = 0; i < options.antiExamples.length; i++) {
      const vector = documents[options.labeled.length + i];
      if (!vector?.length) continue;
      const score = cosineSimilarity(queryVector, vector);
      if (score > antiScore) antiScore = score;
    }

    const ranked = [...scoresByLabel.entries()]
      .map(([label, score]) => ({ label, score }))
      .sort((a, b) => b.score - a.score);
    return {
      matches: contrastiveMatchesFromScores(
        ranked,
        antiScore,
        { minSimilarity: minSim, marginOverAnti: margin },
        limit
      ),
      bestScore: ranked[0]?.score ?? -1,
      antiScore,
      labelScores: ranked
    };
  } catch {
    return empty;
  }
}

/**
 * Best labeled prototype that clears the calibrated contrastive thresholds.
 * Kept as the single-label API for act-class and other exclusive decisions.
 */
export async function matchContrastiveIntent<L extends string>(
  options: ContrastiveMatchOptions<L>
): Promise<ContrastiveMatchResult<L>> {
  const result = await matchContrastiveIntents(options, 1);
  const best = result.matches[0];
  return {
    label: best?.label ?? null,
    score: best?.score ?? result.bestScore,
    antiScore: result.antiScore
  };
}
