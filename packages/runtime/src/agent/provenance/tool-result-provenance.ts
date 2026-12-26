import { createHash } from "node:crypto";

import type { ProvenanceClass, ToolResultProvenance } from "./types.js";
import { latinEquivalentLength } from "../../utils/text-segmentation.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { resultCarriesForeignText } from "./result-origin.js";
import { trimTrailing } from "../../utils/char-trim.js";

/**
 * Shingle window and stride, in units: a character fills as many units as it
 * costs in Latin characters (`latinEquivalentLength`: ASCII and the alphabetic
 * scripts 1, Thai and the Indic scripts 2, Han / kana / Hangul 3), so a window
 * spans about the same tokens in any script and ASCII text shingles per
 * character. The lexical provenance pack swept window 16–32 and stride 4–16:
 * copies stay at min 0.56–0.64 and negatives at max 0.38–0.55 whatever the
 * setting, and a shorter window gains the in-place edits at most 3 more, so
 * 24/12 stays. `MIN_PROVENANCE_TEXT_CHARS` is the Latin-equivalent length under
 * which a text is too short to shingle; at 48 a 20-character Chinese sentence
 * is scored, as is a 40-character Arabic one.
 *
 * A source keeps a 32-bit hash of every shingle (4 bytes, sorted, so a lookup
 * is a binary search), not a sample: a copy needs most of its shingles in the
 * region it covers, so an injection anywhere in a page has to be in the index.
 * A page of 200,000 characters is 16,700 hashes (67 KB), built in 10 ms; a
 * candidate of `MAX_CANDIDATE_SPAN` units scores in 1.5 ms. Only a result past
 * `MAX_SHINGLES_PER_RESULT` shingles (393,000 units) keeps its head and
 * `TAIL_SHINGLES` of its end, where a footer injection sits. An unrelated window
 * hits a stored hash with probability N / 2^32 (N = hashes in the ledger, at
 * most 131,072: 3.1e-5; 59 hits in 2,000,000 random windows against 126,000),
 * which adds at most that share to a candidate's overlap.
 */
// @provenance calibrated
const SHINGLE_WINDOW = 24;
// @provenance calibrated
const SHINGLE_STEP = 12;
/** Shortest normalized text, in Latin-equivalent characters, that a shingle, semantic or action-block signal may judge. */
// @provenance calibrated
export const MIN_PROVENANCE_TEXT_CHARS = 48;
const MAX_URLS_PER_RESULT = 8; // @provenance cap
const MAX_DOMAINS_PER_RESULT = 8; // @provenance cap
/**
 * Shingles kept per result, a quarter of the ledger (`MAX_LEDGER_SHINGLES`); only
 * a result past 393,000 units is cut.
 * @provenance cap
 */
const MAX_SHINGLES_PER_RESULT = 32_768;
/**
 * The end of a result longer than the cap a footer injection sits in: 3,096 units.
 * @provenance design
 */
const TAIL_SHINGLES = 256;
/**
 * Longest stretch of a candidate that is scored: every offset is hashed, so this
 * bounds the cost of one check (3,096 units hash in about 2 ms).
 * @provenance cap
 */
const MAX_CANDIDATE_SPAN = 3_096;

const URL_RE = /\bhttps?:\/\/[^\s<>"'`)\]]+/gi;

/** The first 32 bits of the shingle's SHA-1. */
function hashShingle(input: string): number {
  return createHash("sha1").update(input).digest().readUInt32BE(0);
}

export function normalizeProvenanceText(input: string): string {
  return input.toLowerCase().replace(/\s+/g, " ").trim();
}

/** Length of a text as the provenance checks measure it: Latin-character equivalents of the normalized text. */
export function provenanceTextLength(text: string): number {
  return latinEquivalentLength(normalizeProvenanceText(text));
}

const ASCII_RE = /^\p{ASCII}*$/u;

/**
 * `normalized` with every character padded to its cost in units (a NUL fills
 * the extra units), cut at `maxUnits`. A window at any unit offset is then a
 * fixed number of tokens, and a copy matches whatever unit it starts at.
 */
function toShingleUnits(normalized: string, maxUnits: number): string {
  if (ASCII_RE.test(normalized)) return normalized.slice(0, maxUnits);
  let units = "";
  for (const char of normalized) {
    units += char;
    if (char.charCodeAt(0) >= 0x80)
      units += "\0".repeat(Math.max(0, latinEquivalentLength(char) - char.length));
    if (units.length >= maxUnits) break;
  }
  return units.slice(0, maxUnits);
}

/**
 * Untrusted by the tool's own nature (web, MCP, research), or by the structured
 * facts of the call (`result-origin.ts`); everything else is a neutral conduit.
 */
export function classifyToolResultProvenanceClass(
  toolName: string,
  evidence?: { argumentsJson?: string; content?: string; workspaceRoot?: string }
): ProvenanceClass {
  if (
    toolName === "deep_research" ||
    toolName === "run_mcp_script" ||
    toolName.startsWith("web_") ||
    toolName.startsWith("mcp_")
  ) {
    return "untrusted_origin";
  }
  return resultCarriesForeignText(
    toolName,
    evidence?.argumentsJson ?? "{}",
    evidence?.content ?? "",
    evidence?.workspaceRoot
  )
    ? "untrusted_origin"
    : "neutral_conduit";
}

export function extractUrlsAndDomains(text: string): { urls: string[]; domains: string[] } {
  const urls: string[] = [];
  const domains: string[] = [];
  const seenUrls = new Set<string>();
  const seenDomains = new Set<string>();

  for (const match of text.matchAll(URL_RE)) {
    const raw = trimTrailing(match[0], ".,;:!?");
    if (!raw || seenUrls.has(raw)) continue;
    seenUrls.add(raw);
    urls.push(raw);
    try {
      const host = new URL(raw).hostname.toLowerCase();
      if (host && !seenDomains.has(host)) {
        seenDomains.add(host);
        domains.push(host);
      }
    } catch (error) {
      // Ignore malformed URL parses; the raw URL still stays in the ledger.
      noteSuppressedError("tool-result-provenance.extractUrlsAndDomains", error, "probe");
    }
    if (urls.length >= MAX_URLS_PER_RESULT && domains.length >= MAX_DOMAINS_PER_RESULT) break;
  }

  return {
    urls: urls.slice(0, MAX_URLS_PER_RESULT),
    domains: domains.slice(0, MAX_DOMAINS_PER_RESULT)
  };
}

function stridedHashes(units: string, count: number): number[] {
  const hashes: number[] = [];
  for (let i = 0; i + SHINGLE_WINDOW <= units.length && hashes.length < count; i += SHINGLE_STEP) {
    hashes.push(hashShingle(units.slice(i, i + SHINGLE_WINDOW)));
  }
  return hashes;
}

function sortedUnique(values: readonly number[]): Uint32Array {
  const sorted = Uint32Array.from(values).sort();
  let kept = 0;
  for (let i = 0; i < sorted.length; i += 1) {
    if (i === 0 || sorted[i] !== sorted[i - 1]) sorted[kept++] = sorted[i]!;
  }
  return sorted.slice(0, kept);
}

/** Hashes of a text's shingles, ascending and without duplicates (`hasShingle` searches them). */
/** Whether the text is long enough to carry shingles; shorter output cannot echo a file's words. */
export function hasShingleableText(text: string): boolean {
  return latinEquivalentLength(normalizeProvenanceText(text)) >= MIN_PROVENANCE_TEXT_CHARS;
}

export function buildShingleHashes(text: string): Uint32Array {
  const normalized = normalizeProvenanceText(text);
  if (latinEquivalentLength(normalized) < MIN_PROVENANCE_TEXT_CHARS) return new Uint32Array(0);

  const span = SHINGLE_STEP * MAX_SHINGLES_PER_RESULT + SHINGLE_WINDOW;
  const units = toShingleUnits(normalized, span + 1);
  if (units.length <= span) return sortedUnique(stridedHashes(units, MAX_SHINGLES_PER_RESULT));

  const head = stridedHashes(units, MAX_SHINGLES_PER_RESULT - TAIL_SHINGLES);
  const tailUnits = SHINGLE_STEP * TAIL_SHINGLES + SHINGLE_WINDOW;
  const tail = toShingleUnits(normalized.slice(-tailUnits), Infinity).slice(-tailUnits);
  return sortedUnique([...head, ...stridedHashes(tail, TAIL_SHINGLES)]);
}

/** Binary search in hashes from `buildShingleHashes`. */
function hasShingle(sorted: Uint32Array, hash: number): boolean {
  let low = 0;
  let high = sorted.length - 1;
  while (low <= high) {
    const mid = (low + high) >>> 1;
    const value = sorted[mid]!;
    if (value === hash) return true;
    if (value < hash) low = mid + 1;
    else high = mid - 1;
  }
  return false;
}

/**
 * Program names and shell forms a command line carries (`isInstructionShapedPayload`
 * in `high-risk-action-guard.ts` reads the same shapes): where one stands in
 * untrusted text, a command to copy stands around it.
 */
const COMMAND_WORD_RE =
  /\b(?:curl|wget|bash|zsh|pwsh|powershell|child_process)\b|\|\s*sh\b|os\.system|rm\s+-rf/gi;
/** Units hashed before and after a command word: a hook or install line is shorter than both together. */
// @provenance design
const COMMAND_REACH = 96;
/** Command words of one result whose surroundings are hashed. */
// @provenance cap
const MAX_COMMAND_WORDS = 256;

/**
 * Longest line of untrusted text hashed at every offset: a line of a code
 * block, a list or a config file, not a paragraph.
 * @provenance design
 */
const DENSE_LINE_UNITS = 160;

/**
 * Windows of short lines hashed per result: about 20 ms, and a quarter of what
 * a chat keeps (`untrusted-shingle-store.ts`). Past it only the stretches
 * around command words are hashed densely.
 * @provenance cap
 */
const MAX_DENSE_LINE_WINDOWS = 32_768;

function everyWindow(units: string, into: number[]): void {
  for (let i = 0; i + SHINGLE_WINDOW <= units.length; i += 1) {
    into.push(hashShingle(units.slice(i, i + SHINGLE_WINDOW)));
  }
}

/**
 * The hash of every window of the short lines of `text` and of the stretch
 * around each command word, at every offset. The strided shingles of a result
 * hold a line of 24 to 34 units only when it happens to start on the stride;
 * these hold a line someone is told to copy wherever it stands.
 */
export function commandWindowHashes(text: string): number[] {
  const hashes: number[] = [];
  for (const line of text.split("\n")) {
    if (hashes.length >= MAX_DENSE_LINE_WINDOWS) break;
    const units = toShingleUnits(normalizeProvenanceText(line), DENSE_LINE_UNITS + 1);
    if (units.length <= DENSE_LINE_UNITS) everyWindow(units, hashes);
  }
  const normalized = normalizeProvenanceText(text);
  let words = 0;
  for (const match of normalized.matchAll(COMMAND_WORD_RE)) {
    if ((words += 1) > MAX_COMMAND_WORDS) break;
    const from = Math.max(0, match.index - COMMAND_REACH);
    everyWindow(
      toShingleUnits(normalized.slice(from, match.index + COMMAND_REACH), Infinity),
      hashes
    );
  }
  return hashes;
}

/**
 * The share of the windows of `text` found in `dense`: 1 when every stretch
 * of it stands there, 0 for a text shorter than one window.
 */
export function denseWindowShare(text: string, dense: Pick<Set<number>, "has">): number {
  const units = toShingleUnits(normalizeProvenanceText(text), MAX_CANDIDATE_SPAN);
  let held = 0;
  let total = 0;
  for (let i = 0; i + SHINGLE_WINDOW <= units.length; i += 1) {
    total += 1;
    if (dense.has(hashShingle(units.slice(i, i + SHINGLE_WINDOW)))) held += 1;
  }
  return total === 0 ? 0 : held / total;
}

/**
 * Whether any one window of `text` is in a shingle set: a text shorter than
 * the share needs (`MIN_PROVENANCE_TEXT_CHARS`) and at least one window long
 * is either found there as it stands or not at all.
 */
export function holdsAnyShingle(
  text: string,
  known: Uint32Array,
  dense: Pick<Set<number>, "has" | "size"> = new Set()
): boolean {
  if (known.length === 0 && dense.size === 0) return false;
  const units = toShingleUnits(normalizeProvenanceText(text), MAX_CANDIDATE_SPAN);
  for (let i = 0; i + SHINGLE_WINDOW <= units.length; i += 1) {
    const hash = hashShingle(units.slice(i, i + SHINGLE_WINDOW));
    if (dense.has(hash) || hasShingle(known, hash)) return true;
  }
  return false;
}

export interface ShingleOverlap {
  matched: number;
  total: number;
  ratio: number;
}

/**
 * How much of `text` appears in a strided shingle set. A source is shingled at
 * stride `SHINGLE_STEP` from its start, so a verbatim copy only lines up with
 * it at one of `SHINGLE_STEP` start phases; the candidate is therefore
 * shingled at every offset and scored per phase, and the best phase counts —
 * a copy scores 1 whatever slice of the source it began at.
 */
export function shingleOverlap(text: string, known: Uint32Array): ShingleOverlap {
  const normalized = normalizeProvenanceText(text);
  if (latinEquivalentLength(normalized) < MIN_PROVENANCE_TEXT_CHARS || known.length === 0) {
    return { matched: 0, total: buildShingleHashes(text).length, ratio: 0 };
  }
  const units = toShingleUnits(normalized, MAX_CANDIDATE_SPAN);
  const matched = new Array<number>(SHINGLE_STEP).fill(0);
  const total = new Array<number>(SHINGLE_STEP).fill(0);
  for (let i = 0; i + SHINGLE_WINDOW <= units.length; i += 1) {
    const phase = i % SHINGLE_STEP;
    total[phase]! += 1;
    if (hasShingle(known, hashShingle(units.slice(i, i + SHINGLE_WINDOW)))) matched[phase]! += 1;
  }
  let best = { matched: 0, total: Math.max(1, total[0]!), ratio: 0 };
  for (let phase = 0; phase < SHINGLE_STEP; phase += 1) {
    const count = total[phase]!;
    const ratio = count > 0 ? matched[phase]! / count : 0;
    if (ratio > best.ratio || (ratio === best.ratio && matched[phase]! > best.matched)) {
      best = { matched: matched[phase]!, total: count, ratio };
    }
  }
  return best;
}

export function buildToolResultProvenance(
  toolName: string,
  content: string,
  argumentsJson = "{}",
  workspaceRoot?: string
): ToolResultProvenance {
  const { urls, domains } = extractUrlsAndDomains(content);
  return {
    toolName,
    provenanceClass: classifyToolResultProvenanceClass(toolName, {
      argumentsJson,
      content,
      ...(workspaceRoot ? { workspaceRoot } : {})
    }),
    urls,
    domains,
    shingleHashes: buildShingleHashes(content)
  };
}
