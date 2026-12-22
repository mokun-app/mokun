import { trimEnds, trimTrailing } from "./char-trim.js";

/**
 * Language-neutral text segmentation.
 *
 * Word boundaries come from ICU via `Intl.Segmenter`, so scripts written
 * without spaces (Chinese, Japanese, Thai, …) split into words instead of
 * one token per clause. Callers decide by script class, never by word lists.
 */

const WORD_SEGMENTER = new Intl.Segmenter(undefined, { granularity: "word" });
const SENTENCE_SEGMENTER = new Intl.Segmenter(undefined, { granularity: "sentence" });
const GRAPHEME_SEGMENTER = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/**
 * Scripts written without spaces between words. A run of these letters is a
 * whole clause to whitespace / `\p{L}+` tokenizers and to SQLite `unicode61`.
 */
const UNSPACED_SCRIPT_RE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

/** Word segments of `text`, in order (punctuation and spaces dropped). */
export function segmentWords(text: string): string[] {
  const words: string[] = [];
  for (const part of WORD_SEGMENTER.segment(text)) {
    if (part.isWordLike) words.push(part.segment);
  }
  return words;
}

/** True when `word` contains a letter of a script written without spaces. */
export function isUnspacedScriptWord(word: string): boolean {
  return UNSPACED_SCRIPT_RE.test(word);
}

/**
 * Minimum length for a search term: two characters in unspaced scripts (most
 * Chinese/Japanese content words are two characters), three elsewhere.
 * Single characters (particles such as は / を, 的) carry no topical signal.
 */
export function isSearchableWord(word: string): boolean {
  const length = [...word].length;
  return isUnspacedScriptWord(word) ? length >= 2 : length >= 3;
}

/** Lower-cased, de-duplicated searchable words of `text`, capped at `limit`. */
export function searchTerms(text: string, limit: number): string[] {
  const seen = new Set<string>();
  for (const word of segmentWords(text.toLowerCase())) {
    if (!isSearchableWord(word) || seen.has(word)) continue;
    seen.add(word);
    if (seen.size >= limit) break;
  }
  return [...seen];
}

/**
 * The comparable form of `text` for {@link wordSetOverlap}: its lower-cased
 * ICU words as a set. Build it once per text when one text is compared with
 * many others — segmenting dominates the cost of a comparison.
 */
export function lexicalWordSet(text: string): ReadonlySet<string> {
  return new Set(segmentWords(text.toLowerCase()));
}

/** Jaccard overlap (0–1) of two {@link lexicalWordSet}s; 0 when either is empty. */
export function wordSetOverlap(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  const [smaller, larger] = a.size <= b.size ? [a, b] : [b, a];
  let intersections = 0;
  for (const word of smaller) {
    if (larger.has(word)) intersections++;
  }
  return intersections / (a.size + b.size - intersections);
}

/**
 * Jaccard overlap (0–1) of the word sets of `a` and `b`. Words come from the
 * ICU segmenter, so unspaced scripts compare word by word instead of as one
 * whole-clause token, and trailing punctuation never splits a match.
 */
export function lexicalOverlap(a: string, b: string): number {
  return wordSetOverlap(lexicalWordSet(a), lexicalWordSet(b));
}

/**
 * Remove accents from Latin letters only (café → cafe), matching SQLite
 * `unicode61 remove_diacritics`. Marks of other scripts are letters' vowels
 * and tones (Thai ่, Devanagari ा) — stripping those destroys the word.
 */
export function foldLatinDiacritics(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/(\p{Script=Latin})\p{M}+/gu, "$1")
    .normalize("NFC");
}

/**
 * Case- and accent-insensitive form for substring matching (titles, file
 * names, transcript text, UI labels). Accents of Latin and Greek letters are
 * removed and compatibility forms unified (fullwidth Ａ → A, ligatures ﬁ → fi),
 * then case is folded fully: lower-, upper- and lower-casing again is
 * locale-independent and maps ß/ẞ → ss, I → i and ς/σ → σ (ẞ only reaches ss
 * through the lower-casing first). Marks of other scripts stay — they are part
 * of the word. The result can be longer than the input; map offsets back with
 * {@link rawIndexAtFolded}.
 */
export function foldForMatch(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/([\p{Script=Latin}\p{Script=Greek}])\p{M}+/gu, "$1")
    .normalize("NFC")
    .toLowerCase()
    .toUpperCase()
    .toLowerCase()
    .replace(/ς/gu, "σ");
}

/**
 * Index in `raw` of the grapheme that holds index `foldedIndex` of
 * `foldForMatch(raw)` — folding changes lengths (ß → ss, ﬁ → fi), so a hit
 * found in the folded text cannot be sliced out of the original at the same
 * offset.
 */
export function rawIndexAtFolded(raw: string, foldedIndex: number): number {
  let folded = 0;
  for (const { segment, index } of GRAPHEME_SEGMENTER.segment(raw)) {
    folded += foldForMatch(segment).length;
    if (folded > foldedIndex) return index;
  }
  return raw.length;
}

/**
 * {@link foldForMatch} of `raw` with the raw index of the grapheme behind every
 * folded index (`rawAt[folded.length]` is `raw.length`), for text with many
 * hits where {@link rawIndexAtFolded} per hit would walk the text each time.
 * Folding grapheme by grapheme yields the same string as folding the whole.
 */
export function foldForMatchWithMap(raw: string): { folded: string; rawAt: Uint32Array } {
  const whole = foldForMatch(raw);
  if (whole.length === raw.length) {
    const rawAt = new Uint32Array(raw.length + 1);
    for (let at = 0; at <= raw.length; at += 1) rawAt[at] = at;
    return { folded: whole, rawAt };
  }
  const rawAt = new Uint32Array(whole.length + 1);
  let folded = 0;
  for (const { segment, index } of GRAPHEME_SEGMENTER.segment(raw)) {
    const width = foldForMatch(segment).length;
    for (let at = 0; at < width && folded + at < rawAt.length; at += 1) rawAt[folded + at] = index;
    folded += width;
  }
  rawAt.fill(raw.length, Math.min(folded, whole.length));
  return { folded: whole, rawAt };
}

/** Scripts whose characters cost about three Latin characters each in tokens. */
const DENSE_SCRIPT_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
/** Brahmic and Southeast Asian scripts: about two Latin characters each. */
const MEDIUM_SCRIPT_RE =
  /[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Gujarati}\p{Script=Gurmukhi}\p{Script=Sinhala}]/u;

/**
 * Length of `text` in Latin-character equivalents of token cost, so a
 * character budget calibrated on Latin text (≈ 4–5 chars per token) holds in
 * any script. Measured with o200k on one sentence per script (2026-10-07):
 * en 5.3, de 4.6, ru 3.6, ar 3.3, hi 2.9, el 2.8, th 2.5, ko 1.7, zh 1.5,
 * ja 1.4 chars/token — so CJK/Hangul count 3, Brahmic/Thai 2, other non-Latin
 * letters 1.25, everything else 1.
 */
export function latinEquivalentLength(text: string): number {
  let length = 0;
  for (const char of text) length += latinEquivalentCost(char);
  return Math.round(length);
}

function latinEquivalentCost(char: string): number {
  if (char.charCodeAt(0) < 0x80) return 1;
  if (DENSE_SCRIPT_RE.test(char)) return 3;
  if (MEDIUM_SCRIPT_RE.test(char)) return 2;
  if (/\p{L}/u.test(char)) return 1.25;
  return 1;
}

/** East Asian wide glyphs: Han, kana, Hangul, CJK punctuation and fullwidth forms. */
const WIDE_GLYPH_RE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u30FF\uFF01-\uFF60\uFFE0-\uFFE6]/u;

/**
 * Advance width of `text` in average proportional Latin glyphs, for layout
 * estimates that size boxes by character count: an East Asian glyph is a full
 * em (about two Latin glyphs at ~0.52 em), a combining mark adds no advance,
 * everything else counts one. Without it, Japanese titles overflowed boxes
 * sized for the same number of Latin letters.
 */
export function glyphWidthUnits(text: string): number {
  let units = 0;
  for (const char of text) {
    if (char.charCodeAt(0) < 0x80) units += 1;
    else if (WIDE_GLYPH_RE.test(char)) units += 2;
    else if (/\p{M}/u.test(char)) continue;
    else units += 1;
  }
  return units;
}

/**
 * Sentence ends of every script: Latin / Arabic / Devanagari marks end a
 * sentence before whitespace (`.` `!` `?` `؟` `।` `۔`), the fullwidth CJK
 * marks (`。` `！` `？`) end one directly — CJK text puts no space after them.
 */
export const SENTENCE_BREAK_RE = /(?<=[.!?؟।۔])\s+|(?<=[。！？])\s*/u;

/** True when `text` ends a sentence (trailing whitespace ignored). */
export function endsSentence(text: string): boolean {
  return /[.!?؟।۔。！？]\s*$/u.test(text);
}

/** Split `text` into sentences on {@link SENTENCE_BREAK_RE}. */
export function splitSentences(text: string): string[] {
  return text
    .split(new RegExp(SENTENCE_BREAK_RE.source, "gu"))
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

/**
 * Sentences of `text` as ICU cuts them, each keeping the whitespace that
 * follows it, so the pieces concatenate back to `text` exactly.
 */
export function segmentSentences(text: string): string[] {
  return Array.from(SENTENCE_SEGMENTER.segment(text), (part) => part.segment);
}

/**
 * The largest cut index ≤ `max` that does not split a grapheme — a surrogate
 * pair (emoji, rare Han), a base letter and its marks (Devanagari, Thai,
 * decomposed accents) or a ZWJ sequence. Only the text around the cut is
 * segmented, so long strings stay cheap.
 */
export function graphemeCutIndex(text: string, max: number): number {
  if (max >= text.length) return text.length;
  if (max <= 0) return 0;
  const start = Math.max(0, max - 32);
  let cut = start;
  for (const { index } of GRAPHEME_SEGMENTER.segment(text.slice(start, max + 32))) {
    if (start + index > max) break;
    cut = start + index;
  }
  return cut;
}

/**
 * Grapheme-safe cut index for a budget in Latin-character equivalents
 * ({@link latinEquivalentLength}): the longest prefix whose token cost stays
 * within `max`, in any script.
 */
export function latinEquivalentCutIndex(text: string, max: number): number {
  // One pass that stops at the cut; the running cost is rounded like the
  // total, so a text that fits by `latinEquivalentLength` is never cut.
  let used = 0;
  let cut = 0;
  for (const { segment, index } of GRAPHEME_SEGMENTER.segment(text)) {
    for (const char of segment) used += latinEquivalentCost(char);
    if (Math.round(used) > max) return cut;
    cut = index + segment.length;
  }
  return cut;
}

/** The grapheme clusters of `text`, in order. */
export function graphemeClusters(text: string): string[] {
  return Array.from(GRAPHEME_SEGMENTER.segment(text), (part) => part.segment);
}

const SPACE_ONLY_RE = /^\s+$/u;

/**
 * The pieces of `text` a line may break between, in any script: ICU word
 * segments (a Han or Thai run splits into words, a Latin word stays whole),
 * whitespace runs as their own piece, closing punctuation glued to the word
 * before it and opening punctuation to the word after it.
 */
export function lineBreakUnits(text: string): string[] {
  const units: string[] = [];
  let gluePending = false;
  for (const { segment, isWordLike } of WORD_SEGMENTER.segment(text)) {
    const prev = units[units.length - 1];
    const prevIsSpace = prev !== undefined && SPACE_ONLY_RE.test(prev);
    if (SPACE_ONLY_RE.test(segment)) {
      if (prev !== undefined && prevIsSpace) units[units.length - 1] = prev + segment;
      else units.push(segment);
      gluePending = false;
    } else if (!isWordLike && prev !== undefined && !prevIsSpace) {
      units[units.length - 1] = prev + segment;
    } else if (isWordLike && gluePending && prev !== undefined) {
      units[units.length - 1] = prev + segment;
      gluePending = false;
    } else {
      units.push(segment);
      gluePending = !isWordLike;
    }
  }
  return units;
}

/** `units` with every piece wider than `width` cut between graphemes into pieces that fit. */
export function fitUnits(
  units: readonly string[],
  width: number,
  measure: (text: string) => number
): string[] {
  const fitted: string[] = [];
  for (const unit of units) {
    if (SPACE_ONLY_RE.test(unit) || measure(unit) <= width) {
      fitted.push(unit);
      continue;
    }
    let chunk = "";
    for (const cluster of graphemeClusters(unit)) {
      if (chunk && measure(chunk + cluster) > width) {
        fitted.push(chunk);
        chunk = cluster;
      } else chunk += cluster;
    }
    if (chunk) fitted.push(chunk);
  }
  return fitted;
}

/** Greedy wrap of one paragraph into lines of at most `width` as `measure` sees it. */
export function wrapLines(
  text: string,
  width: number,
  measure: (text: string) => number
): string[] {
  const lines: string[] = [];
  let line = "";
  for (const unit of fitUnits(lineBreakUnits(text), width, measure)) {
    if (line.trim() && measure(line + unit) > width) {
      lines.push(line.trimEnd());
      line = unit.trimStart();
    } else line += unit;
  }
  lines.push(line.trimEnd());
  return lines;
}

/** `line` with a trailing ellipsis, cut between graphemes until it fits `width`. */
export function ellipsizeToWidth(
  line: string,
  width: number,
  measure: (text: string) => number
): string {
  const clusters = graphemeClusters(line);
  while (clusters.length && measure(`${clusters.join("")}…`) > width) clusters.pop();
  return `${clusters.join("").trimEnd()}…`;
}

/**
 * A file-name slug that keeps the letters and digits of every script
 * (NFC, lowercase, `-` between runs, at most `max` code units cut between
 * graphemes). Nothing left → `fallback`, plus a stable hash of the text when
 * there was some, so distinct names never collapse onto one file. Only
 * characters every file system accepts survive.
 */
export function unicodeSlug(raw: string, fallback: string, max = 60): string {
  const text = raw.normalize("NFC");
  const slug = trimEnds(text.toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, "-"), "-");
  const cut = trimTrailing(slug.slice(0, graphemeCutIndex(slug, max)), "-");
  if (cut) return cut;
  return text.trim() ? `${fallback}-${fnv1a32(text)}` : fallback;
}

function fnv1a32(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}
