import { createHash } from "node:crypto";
import { closeSync, openSync, readSync, statSync } from "node:fs";
import path from "node:path";
import type { CooperativeSteps } from "../utils/cooperative-slice.js";
import { countTokens, exceedsTokenLimit, splitTextByTokenLimitSteps } from "../utils/tokenizer.js";
import type { ProjectKnowledgeSourceKind } from "./project-knowledge-types.js";
import { EMAIL_EXTENSIONS } from "../tools/document/formats/email.js";
import { OCR_IMAGE_EXTENSIONS } from "../tools/document/formats/legacy.js";
import { mediaTranscriptionEnabledFor } from "../tools/document/media-transcription.js";
import { looksLikeBinaryContent } from "../tools/document/extract-artifact.js";
import { isCredentialFilePath } from "../replay/redaction.js";
import { SOURCE_TEXT_EXTENSIONS } from "../symbols/source-languages.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export type CandidateFile = {
  path: string;
  label: string;
  kind: ProjectKnowledgeSourceKind;
  /** Logical size, when the walk admitted it (a watcher event carries none). */
  sizeBytes?: number;
};

export type FileRow = {
  id: string;
  path: string;
  label: string;
  source_kind: string;
  size_bytes: number;
  mtime_ms: number;
  content_hash: string;
  indexed_at: number;
  error: string | null;
};

/**
 * Bump when chunk shape changes — files re-index on the next pass (fingerprint carries it).
 * 5: secret values in chunk text are redacted (`redactSecretText`).
 * @provenance contract
 */
export const INDEX_VERSION = 5;
export const DEFAULT_MAX_FILES = 900; // @provenance cap
export const DEFAULT_MAX_DEPTH = 8; // @provenance cap
export const DEFAULT_MAX_FILE_BYTES = 8 * 1024 * 1024; // @provenance cap
export const CHUNK_TARGET_TOKENS = 450;
export const CHUNK_OVERLAP_TOKENS = 45;

export const IGNORED_DIRECTORIES = new Set([
  ".git",
  ".hg",
  ".svn",
  ".mokun",
  ".codegraph",
  "node_modules",
  "dist",
  "build",
  ".next",
  ".turbo",
  "DerivedData",
  "__pycache__",
  ".venv",
  "venv"
]);

export const INDEXABLE_EXTENSIONS = new Set([
  "md",
  "markdown",
  "txt",
  "text",
  "log",
  "csv",
  "tsv",
  "json",
  "jsonl",
  "ndjson",
  "xml",
  "html",
  "htm",
  "yaml",
  "yml",
  "toml",
  "ini",
  "cfg",
  "conf",
  "pdf",
  "doc",
  "docx",
  "rtf",
  "odt",
  "ppt",
  "pptx",
  "odp",
  "xlsx",
  "xls",
  "ods",
  "epub",
  ...EMAIL_EXTENSIONS,
  ...SOURCE_TEXT_EXTENSIONS
]);

/**
 * Source code and style sheets. Their chunks are found by the lexical lanes
 * (symbol names, identifiers) and, in a workspace, by the code graph; a vector
 * of a function body carries little a person's question in words can meet, at
 * the full price of an embedding.
 */
export function isSourceCodePath(filePath: string): boolean {
  return SOURCE_TEXT_EXTENSIONS.has(path.extname(filePath).slice(1).toLowerCase());
}

/** Chunks of this file get a vector: everything a folder reads except source code. */
export function embedsChunksOf(filePath: string, kind: ProjectKnowledgeSourceKind): boolean {
  if (kind === "code") return false;
  return !isSourceCodePath(filePath);
}

/** Binary documents read through the document plane (not as text). */
export const DOCUMENT_INDEX_EXTENSIONS = new Set([
  "pdf",
  "doc",
  "docx",
  "rtf",
  "odt",
  "ppt",
  "pptx",
  "odp",
  "xlsx",
  "xls",
  "ods",
  "epub",
  ...EMAIL_EXTENSIONS,
  // Pictures: OCR text + name + size + date (never bulk captions).
  ...OCR_IMAGE_EXTENSIONS,
  "csv",
  "tsv"
]);

/**
 * Documents may be as large as source admission allows; text/code keep the smaller cap.
 * @provenance cap
 */
export const MAX_DOCUMENT_INDEX_BYTES = 64 * 1024 * 1024;

/**
 * Recordings: transcription is slow, so only in folders the user opted in after seeing the cost (`media-transcription.ts`).
 * @provenance cap
 */
export const MAX_MEDIA_INDEX_BYTES = 4 * 1024 * 1024 * 1024;

export function isDocumentIndexPath(filePath: string): boolean {
  return (
    DOCUMENT_INDEX_EXTENSIONS.has(path.extname(filePath).slice(1).toLowerCase()) ||
    mediaTranscriptionEnabledFor(filePath)
  );
}

/**
 * The one admission rule for a file's extension. Text and code formats index
 * from every source; formats only the document plane can read (pictures via
 * OCR) index from document / folder sources — a code source reads files as
 * text (`extractChunks`), so its icons and screenshots stay out.
 */
export function isIndexableFile(filePath: string, kind: ProjectKnowledgeSourceKind): boolean {
  // Credentials never enter the index: its chunks reach the model and its vectors stay on disk.
  if (isCredentialFilePath(filePath)) return false;
  const ext = path.extname(filePath).slice(1).toLowerCase();
  if (INDEXABLE_EXTENSIONS.has(ext)) return true;
  if (kind === "code") return false;
  return DOCUMENT_INDEX_EXTENSIONS.has(ext) || readsAsText(filePath);
}

const TEXT_SNIFF_BYTES = 512; // @provenance cap

/**
 * Below this, an empty block count is an inline file (NTFS-resident, btrfs-inline), not a placeholder.
 * @provenance design
 */
const PLACEHOLDER_MIN_BYTES = 4096;

/**
 * An online-only cloud file (OneDrive Files On-Demand, iCloud, File Provider)
 * reports its logical size but owns no blocks. Listing and stat leave it
 * online; any content read downloads it, so every read path checks this first.
 */
export function isCloudPlaceholder(fileStat: { size: number; blocks?: number }): boolean {
  return fileStat.size > PLACEHOLDER_MIN_BYTES && fileStat.blocks === 0;
}

/**
 * A file of no listed format that the document plane would read as text (a
 * calendar `.ics`, a `.vcf`, an export without extension): the same test it
 * applies (`looksLikeBinaryContent`), on the first bytes. A user folder had
 * its decision date in `Kalender/Vergabe.ics`, which the plane read and the
 * index never admitted.
 */
function readsAsText(filePath: string): boolean {
  let fd: number | undefined;
  try {
    if (isCloudPlaceholder(statSync(filePath))) return false;
    fd = openSync(filePath, "r");
    const buffer = Buffer.alloc(TEXT_SNIFF_BYTES);
    const read = readSync(fd, buffer, 0, TEXT_SNIFF_BYTES, 0);
    return read > 0 && !looksLikeBinaryContent(buffer.subarray(0, read).toString("utf8"));
  } catch (error) {
    noteSuppressedError("project-knowledge-helpers.readsAsText", error, "probe");
    return false;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

export function shouldIndexFile(
  filePath: string,
  sizeBytes: number,
  maxFileBytes: number,
  kind: ProjectKnowledgeSourceKind
): boolean {
  const media = mediaTranscriptionEnabledFor(filePath);
  const limit = media
    ? MAX_MEDIA_INDEX_BYTES
    : isDocumentIndexPath(filePath)
      ? Math.max(maxFileBytes, MAX_DOCUMENT_INDEX_BYTES)
      : maxFileBytes;
  if (sizeBytes <= 0 || sizeBytes > limit) return false;
  return media || isIndexableFile(filePath, kind);
}

/**
 * Build output dirs are noise in a code workspace, ordinary folders in a
 * user's business folder ("build/Protokoll.md") — the ignore set follows the
 * source kind (grant origin), like workspace_search's ignore profile.
 */
const CODE_ONLY_IGNORED = new Set(["dist", "build", "coverage", ".next", ".turbo", "DerivedData"]);

export function isIgnoredDirectory(name: string, kind: ProjectKnowledgeSourceKind): boolean {
  if (CODE_ONLY_IGNORED.has(name)) return kind === "code";
  return IGNORED_DIRECTORIES.has(name);
}

/**
 * Map a changed file back to the source that owns it, so a targeted re-index
 * gets the same `label`/`kind` the directory walk would have produced.
 *
 * Returns null when the path belongs to no configured source, sits in an ignored
 * directory, or has a non-indexable extension — an unfiltered watcher event must
 * never be able to pull `node_modules` or a binary into the index.
 */
export function resolveCandidateForPath(
  filePath: string,
  sources: readonly { path: string; label?: string | undefined; kind: ProjectKnowledgeSourceKind }[]
): CandidateFile | null {
  const absolute = path.resolve(filePath);
  const admitted = (kind: ProjectKnowledgeSourceKind): boolean =>
    isIndexableFile(absolute, kind) || mediaTranscriptionEnabledFor(absolute);

  let best: { source: (typeof sources)[number]; root: string } | null = null;
  for (const source of sources) {
    const root = path.resolve(source.path);
    if (absolute === root) {
      if (!admitted(source.kind)) return null;
      return { path: absolute, label: source.label ?? path.basename(absolute), kind: source.kind };
    }
    const relative = path.relative(root, absolute);
    if (relative.startsWith("..") || path.isAbsolute(relative)) continue;
    // Most specific source wins, matching the walk's first-match-by-source order.
    if (!best || root.length > best.root.length) best = { source, root };
  }
  if (!best) return null;
  if (!admitted(best.source.kind)) return null;

  const relative = path.relative(best.root, absolute);
  const segments = relative.split(path.sep);
  if (segments.slice(0, -1).some((s) => isIgnoredDirectory(s, best.source.kind))) return null;
  // The walk skips dotfiles; mirror it so the two paths agree on what is
  // indexable and a file cannot flip in and out depending on discovery.
  if (segments.some((s) => s.startsWith("."))) return null;

  return {
    path: absolute,
    label: best.source.label ? `${best.source.label}/${relative}` : relative,
    kind: best.source.kind
  };
}

export function stableFileId(filePath: string): string {
  return createHash("sha256").update(path.resolve(filePath)).digest("hex").slice(0, 24);
}

export function displayPath(workspaceRoot: string, filePath: string): string {
  const relative = path.relative(workspaceRoot, filePath);
  return relative.startsWith("..") || path.isAbsolute(relative) ? filePath : relative;
}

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

export function estimateTokens(text: string): number {
  return Math.max(8, countTokens(text));
}

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

export function trimSnippet(value: string): string {
  return value
    .trim()
    .replace(/\n{3,}/g, "\n\n")
    .slice(0, 2_800);
}
