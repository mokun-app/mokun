/**
 * Chunking strategy per source kind.
 *
 * Documents chunk on paragraphs — the right unit for prose. Source code does
 * not have paragraphs: splitting it on blank lines cuts functions in half and
 * produces chunks whose embedding describes nothing retrievable. Code chunks
 * at *symbol* boundaries instead, using the tree-sitter definitions the symbol
 * plane already parses for 14 languages, so one chunk is one function/class
 * and its embedding means "this is what this symbol does".
 *
 * Every chunk carries a heading (`path › symbolName`) so the symbol name is
 * visible to FTS and the reranker, not only to the vector index — the name is
 * usually the strongest lexical signal a code query has.
 */

import { loadRequiredLanguageParsers } from "../symbols/language-parser.js";
import { parseFileDefinitions } from "../symbols/parse-file.js";
import {
  runCooperatively,
  type CooperativeSlice,
  type CooperativeSteps
} from "../utils/cooperative-slice.js";
import {
  chunkTextSteps,
  CHUNK_TARGET_TOKENS,
  CHUNK_OVERLAP_TOKENS
} from "./project-knowledge-text-chunks.js";
import { exceedsTokenLimit, splitTextByTokenLimitSteps } from "../utils/tokenizer.js";
import type { ProjectKnowledgeSourceKind } from "./project-knowledge-types.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/**
 * Files this large are generated or vendored; symbol chunking is wasted on them.
 * @provenance design
 */
const MAX_CODE_CHUNK_LINES = 4_000;
/**
 * Guard against pathological files producing thousands of chunks.
 * @provenance cap
 */
export const MAX_CODE_CHUNKS = 400;

export interface KnowledgeChunk {
  text: string;
  /** Symbol or section this chunk covers, when identifiable. */
  heading?: string;
  /** Document address of the chunk (`Kosten!A4:F9`, `p=4`, `slide=7`). */
  ref?: string;
  /** `card` = the file's summary card (two-level retrieval); default `chunk`. */
  kind?: "chunk" | "card";
}

/** The chunks of one file, and why it was not indexed whole (a chunk cap) when it was not. */
export interface ChunkedFile {
  chunks: KnowledgeChunk[];
  limitation?: string;
}

/**
 * The limitation text of a file whose chunk cap cut it short: how many chunks
 * were kept, a rounded estimate of how many the whole file would have given
 * (kept ÷ share, never a full chunking pass) and the share covered. `of` names
 * what the share measures.
 */
export function chunkCapLimitation(keptChunks: number, coveredShare: number, of: string): string {
  const count = (n: number) => n.toLocaleString("en-US");
  const percent = coveredShare * 100;
  const shown = percent < 1 ? "<1" : String(Math.min(99, Math.round(percent)));
  const kept = `Only the first ${count(keptChunks)}`;
  if (!(coveredShare > 0)) return `${kept} passages were indexed.`;
  const estimate = keptChunks / coveredShare;
  const unit = 10 ** Math.max(0, Math.floor(Math.log10(estimate)) - 2);
  return `${kept} of about ${count(Math.round(estimate / unit) * unit)} passages were indexed (${shown} % of the ${of}).`;
}

/**
 * Extract the declaration name from a definition line — `export function foo(`
 * → `foo`. Deliberately shallow: this is a retrieval label, not a parser, and
 * the underlying tree-sitter query already guaranteed the line *is* a
 * definition. Returns undefined when no plausible identifier is present.
 */
export function definitionLabel(line: string): string | undefined {
  const withoutComment = line.replace(/\/\/.*$/, "").trim();
  if (!withoutComment) return undefined;
  const match = withoutComment.match(
    /(?:^|\s)(?:function|class|struct|interface|enum|type|def|fn|func|impl|trait|protocol|extension|const|let|var|public|private|internal|static|async|export|default)?\s*([A-Za-z_$][\w$]*)\s*(?=[({<:=]|$)/
  );
  const name = match?.[1];
  if (!name) return undefined;
  // Bare keywords are not names.
  if (
    /^(?:function|class|struct|interface|enum|type|def|fn|func|impl|trait|protocol|extension|const|let|var|public|private|internal|static|async|export|default|return|if|for|while)$/.test(
      name
    )
  ) {
    return undefined;
  }
  return name;
}

/** Lines a cut at `endChar` of `body` (which starts on line `firstLine`) reaches. */
function linesReached(body: string, endChar: number, firstLine: number): number {
  let lines = firstLine;
  for (let at = body.indexOf("\n"); at !== -1 && at < endChar; at = body.indexOf("\n", at + 1)) {
    lines += 1;
  }
  return lines;
}

/**
 * Slice source into symbol-aligned chunks.
 *
 * `definitionLines` are 0-based indices of definition starts (from
 * `parseFileDefinitions`). Everything before the first definition becomes a
 * preamble chunk (imports, file docblock) — often the best answer to "where is
 * X imported". Oversized symbols fall back to token-window splitting so one
 * 2000-line class cannot blow the chunk budget. At `MAX_CODE_CHUNKS` chunking
 * stops; `coveredShare` is the share of the lines before the cut.
 */
export function* chunkSourceByDefinitionsSteps(
  source: string,
  definitionLines: Array<{ lineIndex: number; text: string }>
): CooperativeSteps<{ chunks: KnowledgeChunk[]; truncated: boolean; coveredShare: number }> {
  const lines = source.split("\n");
  if (lines.length === 0) return { chunks: [], truncated: false, coveredShare: 1 };

  const starts = definitionLines
    .map((definition) => definition.lineIndex)
    .filter((index) => index >= 0 && index < lines.length)
    .sort((a, b) => a - b);

  const boundaries = starts[0] === 0 ? starts : [0, ...starts];
  const chunks: KnowledgeChunk[] = [];
  let coveredLines = 0;
  let truncated = false;

  for (let i = 0; i < boundaries.length; i += 1) {
    const start = boundaries[i]!;
    const end = i + 1 < boundaries.length ? boundaries[i + 1]! : lines.length;
    yield;
    const body = lines.slice(start, end).join("\n").trim();
    if (!body) {
      coveredLines = end;
      continue;
    }
    if (chunks.length >= MAX_CODE_CHUNKS) {
      truncated = true;
      break;
    }

    const heading =
      start === 0 && starts[0] !== 0 ? undefined : definitionLabel(lines[start] ?? "");
    const labelled = (text: string): KnowledgeChunk => ({
      text,
      ...(heading ? { heading } : {})
    });

    if (!exceedsTokenLimit(body, CHUNK_TARGET_TOKENS)) {
      chunks.push(labelled(body));
      coveredLines = end;
      continue;
    }
    const split = yield* splitTextByTokenLimitSteps(
      body,
      CHUNK_TARGET_TOKENS,
      CHUNK_OVERLAP_TOKENS,
      MAX_CODE_CHUNKS - chunks.length
    );
    chunks.push(...split.chunks.map(labelled));
    coveredLines = split.truncated ? linesReached(body, split.endChar, start) : end;
    if (split.truncated) {
      truncated = true;
      break;
    }
  }

  return {
    chunks,
    truncated,
    coveredShare: truncated ? Math.min(1, coveredLines / lines.length) : 1
  };
}

function* proseFileSteps(text: string): CooperativeSteps<ChunkedFile> {
  const { chunks, truncated, coveredShare } = yield* chunkTextSteps(text);
  return {
    chunks: chunks.map((chunk) => ({ text: chunk })),
    ...(truncated ? { limitation: chunkCapLimitation(chunks.length, coveredShare, "text") } : {})
  };
}

/**
 * Chunk one indexed file according to its source kind.
 *
 * Code falls back to prose chunking when the language has no tree-sitter query,
 * the parse fails, or the file is too large to be worth parsing — retrieval
 * degrades in quality but never breaks.
 */
export async function chunkForKind(
  kind: ProjectKnowledgeSourceKind,
  filePath: string,
  text: string,
  slice: CooperativeSlice
): Promise<ChunkedFile> {
  if (kind !== "code") return runCooperatively(proseFileSteps(text), slice);

  const lineCount = text.split("\n").length;
  if (lineCount > MAX_CODE_CHUNK_LINES) return runCooperatively(proseFileSteps(text), slice);

  try {
    const parsers = await loadRequiredLanguageParsers([filePath]);
    const definitions = await parseFileDefinitions(filePath, parsers);
    if (definitions && definitions.length > 0) {
      const { chunks, truncated, coveredShare } = await runCooperatively(
        chunkSourceByDefinitionsSteps(text, definitions),
        slice
      );
      if (chunks.length > 0) {
        return {
          chunks,
          ...(truncated
            ? { limitation: chunkCapLimitation(chunks.length, coveredShare, "lines") }
            : {})
        };
      }
    }
  } catch (error) {
    // Parser unavailable / WASM load failure — prose chunking still indexes it.
    noteSuppressedError("project-knowledge-chunking.chunkForKind", error);
  }

  return runCooperatively(proseFileSteps(text), slice);
}

/** Chunk title shown to FTS and the reranker. */
export function chunkTitle(baseTitle: string, chunk: KnowledgeChunk): string {
  return chunk.heading ? `${baseTitle} › ${chunk.heading}` : baseTitle;
}
