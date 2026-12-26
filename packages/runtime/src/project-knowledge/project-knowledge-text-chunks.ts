/** Paragraph-packed, capped chunking of one text. */

import type { CooperativeSteps } from "../utils/cooperative-slice.js";
import { exceedsTokenLimit, splitTextByTokenLimitSteps } from "../utils/tokenizer.js";

export const CHUNK_TARGET_TOKENS = 450;
export const CHUNK_OVERLAP_TOKENS = 45;

export interface BoundedChunks {
  chunks: string[];
  /** The chunk cap ended chunking before the text did. */
  truncated: boolean;
  /** Share of the text the kept chunks reach, by character offset of the last one; 1 unless truncated. */
  coveredShare: number;
}

/**
 * Most chunks one text file keeps; the file's card is not among them.
 * @provenance cap
 */
export const MAX_TEXT_CHUNKS = 400;

function* paragraphsOf(text: string): Generator<{ text: string; start: number; end: number }> {
  const separator = /\n{2,}/gu;
  let start = 0;
  for (let match = separator.exec(text); match; match = separator.exec(text)) {
    yield { text: text.slice(start, match.index), start, end: match.index };
    start = match.index + match[0].length;
  }
  yield { text: text.slice(start), start, end: text.length };
}

/**
 * Paragraph-packed chunks of up to `CHUNK_TARGET_TOKENS`; an oversize
 * paragraph is split by token windows. Chunking stops at `maxChunks`, so the
 * cost follows the chunks kept and `truncated` / `coveredShare` say how much of
 * the text the cap left out.
 */
export function* chunkTextSteps(
  text: string,
  maxChunks = MAX_TEXT_CHUNKS
): CooperativeSteps<BoundedChunks> {
  const normalized = text
    .replace(/\r\n/g, "\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();
  if (!normalized) return { chunks: [], truncated: false, coveredShare: 1 };

  const chunks: string[] = [];
  let keptEnd = 0;
  let truncated = false;
  let current = "";
  let currentEnd = 0;
  const keep = (pieces: string[], end: number): boolean => {
    if (chunks.length + pieces.length > maxChunks) return false;
    chunks.push(...pieces);
    keptEnd = end;
    return true;
  };

  for (const paragraph of paragraphsOf(normalized)) {
    const next = current ? `${current}\n\n${paragraph.text}` : paragraph.text;
    yield;
    if (!exceedsTokenLimit(next, CHUNK_TARGET_TOKENS)) {
      current = next;
      currentEnd = paragraph.end;
      continue;
    }
    if (current && !keep([current], currentEnd)) {
      truncated = true;
      break;
    }
    current = "";
    if (!exceedsTokenLimit(paragraph.text, CHUNK_TARGET_TOKENS)) {
      current = paragraph.text;
      currentEnd = paragraph.end;
      continue;
    }
    if (chunks.length >= maxChunks) {
      truncated = true;
      break;
    }
    const split = yield* splitTextByTokenLimitSteps(
      paragraph.text,
      CHUNK_TARGET_TOKENS,
      CHUNK_OVERLAP_TOKENS,
      maxChunks - chunks.length
    );
    const leading = paragraph.text.length - paragraph.text.trimStart().length;
    if (split.chunks.length > 0) keep(split.chunks, paragraph.start + leading + split.endChar);
    if (split.truncated) {
      truncated = true;
      break;
    }
  }
  if (!truncated && current && !keep([current], currentEnd)) truncated = true;
  return {
    chunks,
    truncated,
    coveredShare: truncated ? Math.min(1, keptEnd / normalized.length) : 1
  };
}
