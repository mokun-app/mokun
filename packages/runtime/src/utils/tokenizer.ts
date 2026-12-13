import { createRequire } from "node:module";
import type GptTokenizer from "gpt-tokenizer";

import { runSteps, type CooperativeSteps } from "./cooperative-slice.js";
import { graphemeCutIndex } from "./text-segmentation.js";
import { loadOnce } from "./load-once.js";

/** The encoder tables load with the first count, not with the process. */
const requireOwn = createRequire(import.meta.url);
const library = loadOnce(() => requireOwn("gpt-tokenizer") as { default: typeof GptTokenizer });

/**
 * Text reaching a budget estimate is untrusted (fetched pages, tool output): a
 * model card spells `<|im_end|>` out as characters. The library rejects such a
 * literal by default and would count it as one control token when allowed; the
 * provider sees the characters, so the estimate counts them as ordinary text
 * (several tokens, never a throw). Every encode in this module passes these
 * options — this module is the only importer of the library.
 */
const PLAIN_TEXT = { disallowedSpecial: new Set<string>() };

/**
 * Count tokens using the default gpt-tokenizer encoding. The package default is
 * currently o200k_base, which is the right broad fallback for modern
 * OpenAI-compatible models. Provider-reported usage is still preferred when
 * available, but this is much better than chars/4 for local preflight budgets.
 */
export function countTokens(text: string): number {
  if (!text || text.length === 0) return 0;
  return library().default.countTokens(text, PLAIN_TEXT);
}

/**
 * Upper bound on the characters held as memo keys. A 128k-token window is
 * ~500k chars; 4M leaves room for the whole history plus the tool block
 * across several sessions while capping retained memory at a few MB.
 * @provenance cap
 */
const TOKEN_MEMO_MAX_CHARS = 4_000_000;
const tokenMemo = new Map<string, number>();
let tokenMemoChars = 0;

/**
 * {@link countTokens} memoized by content (LRU, bounded by key characters).
 *
 * For text that is re-counted every tool-loop turn — history messages and the
 * tool block in the prompt-budget estimate. A history message is unchanged
 * from one turn to the next, so its count is computed once per content version
 * instead of re-running the BPE tokenizer over the whole conversation each
 * turn. Keyed by content, not object identity: request views rebuild message
 * objects every turn, and a content change is always a cache miss.
 */
export function countTokensMemo(text: string): number {
  if (!text) return 0;
  const cached = tokenMemo.get(text);
  if (cached !== undefined) {
    tokenMemo.delete(text);
    tokenMemo.set(text, cached);
    return cached;
  }
  const count = countTokens(text);
  if (text.length > TOKEN_MEMO_MAX_CHARS) return count;
  tokenMemo.set(text, count);
  tokenMemoChars += text.length;
  for (const key of tokenMemo.keys()) {
    if (tokenMemoChars <= TOKEN_MEMO_MAX_CHARS) break;
    tokenMemo.delete(key);
    tokenMemoChars -= key.length;
  }
  return count;
}

/** Test seam: memo size, so tests can assert hits without timing. */
export function tokenMemoStats(): { entries: number; chars: number } {
  return { entries: tokenMemo.size, chars: tokenMemoChars };
}

/** A token boundary that is also a character boundary, with its offset in the text. */
interface TokenCursor {
  token: number;
  char: number;
}

/**
 * What a decoder writes for a byte sequence that is not a whole character.
 * @provenance external
 */
const REPLACEMENT_CHAR = 0xfffd;

/**
 * Characters of `text` that the tokens `[from.token, to)` spell out in full.
 * A token cut inside a multi-byte character decodes to U+FFFD at the end of
 * the slice; that character belongs to the next window.
 */
function spelledChars(
  text: string,
  tokens: number[],
  from: TokenCursor,
  to: number
): { length: number; whole: boolean } {
  const decoded = library().default.decode(tokens.slice(from.token, to));
  let length = decoded.length;
  while (
    length > 0 &&
    decoded.charCodeAt(length - 1) === REPLACEMENT_CHAR &&
    text.charCodeAt(from.char + length - 1) !== REPLACEMENT_CHAR
  ) {
    length--;
  }
  return { length, whole: length === decoded.length };
}

/**
 * The last token boundary in `(from, to]` that falls between two graphemes.
 * Failing that, with `ahead` the first such boundary after `to` that stays
 * within `limitChar`, then one inside a grapheme but between characters, then
 * the first whole-character boundary after `to`.
 */
function cutBefore(
  text: string,
  tokens: number[],
  from: TokenCursor,
  to: number,
  { limitChar = text.length, ahead = false } = {}
): TokenCursor {
  let betweenChars: TokenCursor | null = null;
  for (let token = Math.min(to, tokens.length); token > from.token; token--) {
    const { length, whole } = spelledChars(text, tokens, from, token);
    const char = from.char + length;
    if (!whole || char > limitChar) continue;
    if (graphemeCutIndex(text, char) === char) return { token, char };
    betweenChars ??= { token, char };
  }
  for (let token = to + 1; ahead && token < tokens.length; token++) {
    const { length, whole } = spelledChars(text, tokens, from, token);
    const char = from.char + length;
    if (char > limitChar) break;
    if (whole && graphemeCutIndex(text, char) === char) return { token, char };
  }
  if (betweenChars) return betweenChars;
  for (let token = to + 1; token < tokens.length; token++) {
    const { length, whole } = spelledChars(text, tokens, from, token);
    if (whole) return { token, char: from.char + length };
  }
  return { token: tokens.length, char: text.length };
}

export function truncateToTokenLimit(text: string, maxTokens: number): string {
  if (!text || maxTokens <= 0) return "";
  const tokens = library().default.encode(text, PLAIN_TEXT);
  if (tokens.length <= maxTokens) return text;
  const stop = cutBefore(text, tokens, { token: 0, char: 0 }, maxTokens);
  return stop.token > maxTokens ? "" : trimToNaturalBoundary(text.slice(0, stop.char));
}

/**
 * The encoder's merge cache keeps 100k pieces and evicts through a scan that
 * grows with the entries it deleted: once a dense text (base64, hashes) has
 * filled it, encoding any novel text runs ~30× slower until it is cleared. A
 * piece is at least one character, so clearing before this many characters have
 * been encoded keeps the cache below capacity.
 * @provenance derived
 */
const MERGE_CACHE_SAFE_CHARS = 90_000;
let encodedSinceClear = 0;

function reserveMergeCache(chars: number): void {
  if (encodedSinceClear + chars > MERGE_CACHE_SAFE_CHARS) {
    library().default.clearMergeCache();
    encodedSinceClear = 0;
  }
}

function settleMergeCache(chars: number): void {
  if (chars > MERGE_CACHE_SAFE_CHARS) library().default.clearMergeCache();
  else encodedSinceClear += chars;
}

function withMergeCacheGuard<T>(text: string, encode: (text: string) => T): T {
  reserveMergeCache(text.length);
  const result = encode(text);
  settleMergeCache(text.length);
  return result;
}

/**
 * Regex pieces tokenized between two pause points; a piece is a word, so a step stays well under a millisecond.
 * @provenance design
 */
const ENCODE_PIECES_PER_STEP = 512;

/**
 * The library's `encode` as steps: the encoder yields the tokens of one regex
 * piece at a time and the pieces tokenize independently, so the result is the
 * same list while a long text no longer holds the event loop in one call.
 */
function* encodeSteps(text: string): CooperativeSteps<number[]> {
  reserveMergeCache(text.length);
  const tokens: number[] = [];
  let pieces = 0;
  for (const piece of library().default.encodeGenerator(text, PLAIN_TEXT)) {
    tokens.push(...piece);
    pieces += 1;
    if (pieces % ENCODE_PIECES_PER_STEP === 0) yield;
  }
  settleMergeCache(text.length);
  return tokens;
}

/** {@link countTokens} for loops that tokenize a whole file piece by piece; keeps the merge cache healthy. */
export function countTokensBulk(text: string): number {
  return withMergeCacheGuard(text, countTokens);
}

/**
 * Characters a probe or prefix window assumes per token; prose runs 3–5, base64 and minified code fewer.
 * @provenance design
 */
const PROBE_CHARS_PER_TOKEN = 6;
// @provenance design
const PREFIX_CHARS_PER_TOKEN = 3;
/**
 * Tokens near the end of a prefix may tokenize differently once more text follows.
 * @provenance design
 */
const PREFIX_SEAM_TOKENS = 32;

/**
 * True when `text` holds more than `limit` tokens. Only a growing prefix is
 * encoded: encoding time grows faster than linearly with length, so counting a
 * multi-megabyte paragraph to learn that it cannot fit a chunk would cost
 * seconds.
 */
export function exceedsTokenLimit(text: string, limit: number): boolean {
  let probe = Math.max(1, limit) * PROBE_CHARS_PER_TOKEN;
  while (probe < text.length) {
    // A prefix can count a token or two more than the whole text does at its cut.
    if (countTokensBulk(text.slice(0, probe)) > limit + 2) return true;
    probe *= 4;
  }
  return countTokensBulk(text) > limit;
}

export interface TokenSplit {
  chunks: string[];
  /** The `maxChunks` stop (or an empty window) ended the split before the text did. */
  truncated: boolean;
  /** Character offset in the trimmed text where the last kept chunk ends; the text length unless truncated. */
  endChar: number;
}

/**
 * Overlapping token windows over `text`. With a finite `maxChunks` only a
 * prefix long enough for that many windows is encoded, so the cost follows the
 * chunks kept, not the size of the text that is dropped.
 */
export function* splitTextByTokenLimitSteps(
  text: string,
  targetTokens: number,
  overlapTokens = 0,
  maxChunks = Number.POSITIVE_INFINITY
): CooperativeSteps<TokenSplit> {
  const normalized = text.trim();
  if (!normalized) return { chunks: [], truncated: false, endChar: 0 };
  if (targetTokens <= 0)
    return { chunks: [normalized], truncated: false, endChar: normalized.length };

  let limit = Number.isFinite(maxChunks)
    ? (maxChunks + 1) * targetTokens * PREFIX_CHARS_PER_TOKEN
    : Number.POSITIVE_INFINITY;
  for (;;) {
    const cut =
      limit >= normalized.length ? normalized.length : graphemeCutIndex(normalized, limit);
    const whole = cut >= normalized.length;
    const result: TokenSplit | { made: number } = yield* windowChunks(
      whole ? normalized : normalized.slice(0, cut),
      whole,
      targetTokens,
      overlapTokens,
      maxChunks
    );
    if ("chunks" in result) return result;
    // The windows made so far scale to what the cap needs; re-encode a prefix that long.
    limit *= Math.min(4, Math.max(1.5, ((maxChunks + 1) / Math.max(1, result.made)) * 1.1));
  }
}

export function splitTextByTokenLimitBounded(
  text: string,
  targetTokens: number,
  overlapTokens = 0,
  maxChunks = Number.POSITIVE_INFINITY
): TokenSplit {
  return runSteps(splitTextByTokenLimitSteps(text, targetTokens, overlapTokens, maxChunks));
}

export function splitTextByTokenLimit(
  text: string,
  targetTokens: number,
  overlapTokens = 0,
  maxChunks = Number.POSITIVE_INFINITY
): string[] {
  return splitTextByTokenLimitBounded(text, targetTokens, overlapTokens, maxChunks).chunks;
}

/** One pass of windows over `text`; `{ made }` when a prefix ran out before the cap or the text did. */
function* windowChunks(
  text: string,
  whole: boolean,
  targetTokens: number,
  overlapTokens: number,
  maxChunks: number
): CooperativeSteps<TokenSplit | { made: number }> {
  const tokens = yield* encodeSteps(text);
  if (tokens.length <= targetTokens) {
    return whole ? { chunks: [text], truncated: false, endChar: text.length } : { made: 0 };
  }

  // Windows are cut on grapheme boundaries and read back from the text itself,
  // so a chunk is always a substring of the input.
  const chunks: string[] = [];
  let cursor: TokenCursor = { token: 0, char: 0 };
  let coveredChars = 0;
  let coveredTokens = 0;
  while (cursor.token < tokens.length && chunks.length < maxChunks) {
    const end = cursor.token + targetTokens;
    if (!whole && end + PREFIX_SEAM_TOKENS > tokens.length) return { made: chunks.length };
    // The rest fits: it is the last chunk. Trimming it to a boundary and stepping
    // on re-emitted the tail once per overlap token — up to `overlapTokens`
    // near-copies per paragraph. A rest inside the previous chunk adds nothing.
    if (end >= tokens.length) {
      const rest = text.slice(cursor.char).trim();
      if (rest && text.slice(coveredChars).trim()) chunks.push(rest);
      coveredChars = text.length;
      coveredTokens = tokens.length;
      break;
    }
    const stop = cutBefore(text, tokens, cursor, end);
    const chunk = trimToNaturalBoundary(text.slice(cursor.char, stop.char), 0.65);
    if (!chunk) {
      cursor = stop;
      continue;
    }
    chunks.push(chunk);

    const consumed = Math.max(1, countTokensBulk(chunk));
    coveredChars = cursor.char + chunk.length;
    coveredTokens = cursor.token + consumed;
    const step = cursor.token + Math.max(1, consumed - overlapTokens);
    cursor = cutBefore(text, tokens, cursor, step, { limitChar: coveredChars, ahead: true });
    yield;
  }

  const truncated = !whole || coveredTokens < tokens.length;
  return { chunks, truncated, endChar: truncated ? coveredChars : text.length };
}

export function trimToNaturalBoundary(text: string, minFraction = 0.75): string {
  const trimmed = text.trimEnd();
  if (!trimmed) return "";

  const minIndex = Math.floor(trimmed.length * minFraction);
  const breakPatterns = [
    /\n\n+(?=[^\n]*$)/u,
    /\n(?=[^\n]*$)/u,
    // Sentence and clause marks of every script; CJK marks need no space after.
    /(?:[.!?؟।۔]\s+|[。！？])(?=[^.!?؟।۔。！？]*$)/u,
    /(?:[,;:،]\s+|[、，；：])(?=[^,;:،、，；：]*$)/u,
    /\s+(?=\S*$)/u
  ];

  for (const pattern of breakPatterns) {
    const match = findLastMatch(trimmed, pattern);
    if (match && match.index >= minIndex) {
      return trimmed.slice(0, match.index + match.text.length).trimEnd();
    }
  }

  return trimmed;
}

function findLastMatch(text: string, pattern: RegExp): { index: number; text: string } | null {
  const global = new RegExp(
    pattern.source,
    pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`
  );
  let last: { index: number; text: string } | null = null;
  for (const match of text.matchAll(global)) {
    last = { index: match.index ?? 0, text: match[0] };
  }
  return last;
}
