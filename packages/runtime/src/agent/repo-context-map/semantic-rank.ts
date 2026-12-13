import { cosineSimilarity } from "../../embeddings/contrastive-match.js";
import type { EmbeddingProvider } from "../../embeddings/embedding-provider.js";
import type { FileIndexEntry } from "../../symbols/types.js";
import {
  isSearchableWord,
  latinEquivalentLength,
  segmentWords
} from "../../utils/text-segmentation.js";
import { LruMap } from "../../utils/lru-map.js";
import type { RankedFileEntry } from "./types.js";

const MAX_SEMANTIC_CANDIDATES = 120; // @provenance cap
const MAX_SYMBOLS_PER_DOC = 60; // @provenance cap
const MIN_QUERY_TERMS = 2;
const MIN_SINGLE_TERM_LENGTH = 8;
/**
 * Message→file-doc cosine floor (path + defined/used symbols as `document`).
 * Calibrated 2026-10-07 against the bundled EmbeddingGemma 2 (q4,
 * `embeddings/calibration/run-threshold-calibration.ts`, 36 real files of
 * this repo, 16 change requests): relevant files 0.646–0.764, unrelated up
 * to 0.730 — at 0.66, 10/12 relevant and 30/312 unrelated files get a boost
 * (EmbeddingGemma-300m at its 0.52: 11/12 and 24/312). Symbol lists separate
 * worse than prose; the floor only gates a ranking boost.
 * @provenance calibrated
 */
const SEMANTIC_MIN_SCORE = 0.66;
const SEMANTIC_BOOST_WEIGHT = 0.9;

interface CachedVector {
  mtime: number;
  size: number;
  text: string;
  vector: number[];
}

/**
 * Document vectors kept across requests: sixteen requests' worth of
 * candidates. A vector is a few KB, and only the files a recent request ranked
 * can be asked for again; the oldest drop out first.
 * @provenance cap
 */
export const MAX_CACHED_DOCUMENT_VECTORS = MAX_SEMANTIC_CANDIDATES * 16;

const vectorCache = new LruMap<string, CachedVector>(MAX_CACHED_DOCUMENT_VECTORS);

function queryTerms(query: string): string[] {
  return segmentWords(query.toLowerCase()).filter(isSearchableWord);
}

function shouldUseSemanticRanking(query: string): boolean {
  const terms = queryTerms(query);
  return (
    terms.length >= MIN_QUERY_TERMS ||
    terms.some((term) => latinEquivalentLength(term) >= MIN_SINGLE_TERM_LENGTH)
  );
}

export function fileDocText(relPath: string, entry?: FileIndexEntry): string {
  const normalized = relPath.replace(/\\/g, "/");
  const parts = [`path: ${normalized}`, `file: ${normalized.split("/").pop() ?? normalized}`];
  if (entry) {
    const definitions: string[] = [];
    const references: string[] = [];
    for (const symbol of entry.symbols.slice(0, MAX_SYMBOLS_PER_DOC)) {
      if (!symbol.n) continue;
      if (symbol.t === "d") definitions.push(symbol.n);
      else references.push(symbol.n);
    }
    if (definitions.length) parts.push(`defines: ${[...new Set(definitions)].join(" ")}`);
    if (references.length) parts.push(`uses: ${[...new Set(references)].slice(0, 40).join(" ")}`);
  }
  return parts.join("\n");
}

function cacheKey(provider: EmbeddingProvider, relPath: string): string {
  return `${provider.id}\0${relPath}`;
}

async function getDocumentVectors(input: {
  provider: EmbeddingProvider;
  candidates: Array<{ relPath: string; text: string; mtime: number; size: number }>;
}): Promise<Map<string, number[]>> {
  const vectors = new Map<string, number[]>();
  const missing: Array<{ relPath: string; text: string; mtime: number; size: number }> = [];

  for (const candidate of input.candidates) {
    const cached = vectorCache.get(cacheKey(input.provider, candidate.relPath));
    if (
      cached &&
      cached.mtime === candidate.mtime &&
      cached.size === candidate.size &&
      cached.text === candidate.text
    ) {
      vectors.set(candidate.relPath, cached.vector);
    } else {
      missing.push(candidate);
    }
  }

  if (missing.length > 0) {
    // The map waits on these vectors (bounded by its timeout): never behind index backfill.
    const embedded = await input.provider.embed(
      missing.map((candidate) => candidate.text),
      "document",
      { lane: "interactive" }
    );
    missing.forEach((candidate, index) => {
      const vector = embedded[index] ?? [];
      if (vector.length === 0) return;
      vectorCache.set(cacheKey(input.provider, candidate.relPath), {
        mtime: candidate.mtime,
        size: candidate.size,
        text: candidate.text,
        vector
      });
      vectors.set(candidate.relPath, vector);
    });
  }

  return vectors;
}

export async function boostRankedFilesWithSemantic(input: {
  rankedFiles: RankedFileEntry[];
  indexedFiles: Record<string, FileIndexEntry>;
  userMessage: string;
  provider: EmbeddingProvider;
}): Promise<{ rankedFiles: RankedFileEntry[]; applied: boolean }> {
  if (input.rankedFiles.length === 0 || !shouldUseSemanticRanking(input.userMessage)) {
    return { rankedFiles: input.rankedFiles, applied: false };
  }

  const candidates = input.rankedFiles.slice(0, MAX_SEMANTIC_CANDIDATES).map((file) => {
    const entry = input.indexedFiles[file.relPath];
    return {
      relPath: file.relPath,
      text: fileDocText(file.relPath, entry),
      mtime: entry?.mtime ?? 0,
      size: entry?.size ?? 0
    };
  });

  const queryVector = (await input.provider.embed([input.userMessage], "query"))[0] ?? [];
  if (queryVector.length === 0) return { rankedFiles: input.rankedFiles, applied: false };

  const docVectors = await getDocumentVectors({ provider: input.provider, candidates });
  if (docVectors.size === 0) return { rankedFiles: input.rankedFiles, applied: false };

  const scores = new Map<string, number>();
  for (const candidate of candidates) {
    const vector = docVectors.get(candidate.relPath);
    if (!vector) continue;
    const score = cosineSimilarity(queryVector, vector);
    if (score >= SEMANTIC_MIN_SCORE) scores.set(candidate.relPath, score);
  }
  if (scores.size === 0) return { rankedFiles: input.rankedFiles, applied: false };

  const maxRank = Math.max(...input.rankedFiles.map((file) => file.fileRank), 0);
  const rankScale = maxRank > 0 ? maxRank : 1 / Math.max(input.rankedFiles.length, 1);
  const boosted = input.rankedFiles
    .map((file) => {
      const score = scores.get(file.relPath);
      if (score === undefined) return file;
      const normalizedScore = (score - SEMANTIC_MIN_SCORE) / (1 - SEMANTIC_MIN_SCORE);
      return {
        ...file,
        fileRank: file.fileRank + rankScale * SEMANTIC_BOOST_WEIGHT * normalizedScore
      };
    })
    .sort((a, b) => b.fileRank - a.fileRank);

  return { rankedFiles: boosted, applied: true };
}

export const SEMANTIC_REPO_CONTEXT_LIMITS = {
  maxCandidates: MAX_SEMANTIC_CANDIDATES,
  minScore: SEMANTIC_MIN_SCORE
};
