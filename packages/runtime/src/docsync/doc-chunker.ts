/**
 * Heading-aware, token-budgeted chunking for synced documentation.
 *
 * Structure-aware chunking + BM25 is the highest-accuracy retrieval combo in
 * published chunking comparisons — we split on markdown headings first so a
 * chunk never straddles two unrelated API sections, then enforce a token
 * budget (with overlap) on oversized sections. Every chunk carries its
 * nearest heading so search results stay self-describing.
 */

import { countTokens, splitTextByTokenLimit } from "../utils/tokenizer.js";

export interface DocChunk {
  /** Nearest preceding heading (empty string for preamble content). */
  heading: string;
  content: string;
  index: number;
}

const TARGET_TOKENS = 450;
const OVERLAP_TOKENS = 45;
const MAX_CHUNKS_PER_PAGE = 400; // @provenance cap
/** Sections smaller than this merge into the next one to avoid confetti chunks. */
const MIN_SECTION_TOKENS = 40;

interface Section {
  heading: string;
  lines: string[];
}

export function chunkDocMarkdown(content: string): DocChunk[] {
  const normalized = content.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  // 1. Split into heading-delimited sections (h1–h4).
  const sections: Section[] = [];
  let current: Section = { heading: "", lines: [] };
  for (const line of normalized.split("\n")) {
    const headingMatch = line.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      if (current.lines.join("\n").trim()) sections.push(current);
      current = { heading: headingMatch[1]!.trim(), lines: [line] };
    } else {
      current.lines.push(line);
    }
  }
  if (current.lines.join("\n").trim()) sections.push(current);

  // 2. Merge tiny sections forward so chunks stay substantive.
  const merged: Section[] = [];
  for (const section of sections) {
    const previous = merged[merged.length - 1];
    if (
      previous &&
      countTokens(previous.lines.join("\n")) < MIN_SECTION_TOKENS &&
      merged.length > 0
    ) {
      previous.lines.push(...section.lines);
      // Keep both headings discoverable in metadata, not just the tiny one's.
      if (!previous.heading) previous.heading = section.heading;
      else if (section.heading && section.heading !== previous.heading) {
        previous.heading = `${previous.heading} / ${section.heading}`;
      }
    } else {
      merged.push({ ...section, lines: [...section.lines] });
    }
  }

  // 3. Token-budget each section; oversized sections split with overlap.
  const chunks: DocChunk[] = [];
  for (const section of merged) {
    if (chunks.length >= MAX_CHUNKS_PER_PAGE) break;
    const text = section.lines.join("\n").trim();
    if (!text) continue;

    if (countTokens(text) <= TARGET_TOKENS) {
      chunks.push({ heading: section.heading, content: text, index: chunks.length });
      continue;
    }

    const pieces = splitTextByTokenLimit(
      text,
      TARGET_TOKENS,
      OVERLAP_TOKENS,
      MAX_CHUNKS_PER_PAGE - chunks.length
    );
    for (const piece of pieces) {
      chunks.push({ heading: section.heading, content: piece, index: chunks.length });
    }
  }

  return chunks;
}
