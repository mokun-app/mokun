/**
 * Pure cutting helpers of the speech chunker: sentence ends of a projected
 * line, the source offset a projected position maps back to, clause cuts for a
 * fast first chunk, and splitting an over-long sentence.
 */

import {
  latinEquivalentLength,
  lineBreakUnits,
  segmentSentences
} from "../utils/text-segmentation.js";

/**
 * Speech pace of the Supertonic voices in Latin-equivalent characters per
 * second of audio, after the silence at the edges: German and English
 * sentences of 19 to 109 characters measured 15.8 to 23.7 (median about 18).
 * @provenance measured
 */
const SPEECH_UNITS_PER_SECOND = 17;

/**
 * Smallest chunk that may end at a clause: three and a half seconds of speech,
 * one intonation phrase. A chunk is spoken as if it ended a sentence, so a
 * shorter head sounds clipped.
 * @provenance derived 3.5 s * SPEECH_UNITS_PER_SECOND
 */
const CLAUSE_CUT_MIN_LENGTH = Math.round(3.5 * SPEECH_UNITS_PER_SECOND);

/**
 * The first chunk is cut at a clause only once this much text waits for a
 * sentence end: six seconds of speech. A first sentence below that is
 * waited for whole; above it the voice would stay silent for the stream time
 * plus the synthesis (0.2 s fixed + about 0.1 s per second of audio).
 * @provenance derived 6 s * SPEECH_UNITS_PER_SECOND
 */
const CLAUSE_CUT_TRIGGER_LENGTH = 6 * SPEECH_UNITS_PER_SECOND;

/**
 * A later sentence still without its end is cut at a clause once this much
 * text waits: ten seconds of speech, so a slowly streaming model never leaves
 * the voice silent for a whole very long sentence, while ordinary sentences
 * (up to about 25 words) stay whole.
 * @provenance derived 10 s * SPEECH_UNITS_PER_SECOND
 */
export const LONG_SENTENCE_TRIGGER_LENGTH = 10 * SPEECH_UNITS_PER_SECOND;

/**
 * Longest chunk handed to the engine, in Latin-equivalent characters; a
 * longer sentence is split between words.
 * @provenance design
 */
export const MAX_CHUNK_LENGTH = 220;

const CLAUSE_END_RE = /[,;:，、；：—–]$/u;
const TERMINAL_RE = /[.!?؟।۔。！？]$/u;
const FULLWIDTH_TERMINAL_RE = /[。！？]$/u;
/** Source characters that close an inline construct right after the sentence mark. */
const CLOSER_RE = /[*_~`)\]]/u;
const HAN_KANA_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const HAS_WORD_RE = /[\p{L}\p{N}]/u;
/** A digit and its period: an ordinal ("1. Dezember") or a number in progress, never a sentence end. */
const ORDINAL_END_RE = /\d\.$/u;
const ENDS_IN_WORD_RE = /[\p{L}\p{N}]$/u;

/**
 * Index just past each sentence of `projected` (trailing whitespace excluded);
 * a piece with no letter or digit (stray markup, a lone mark) joins the sentence before it,
 * and so does the piece after a digit with a period (ICU ends a sentence after "1." in "vom 1. Dezember").
 */
export function sentenceEnds(projected: string): number[] {
  const ends: number[] = [];
  let at = 0;
  let previous = "";
  for (const part of segmentSentences(projected)) {
    at += part.length;
    const end = at - (part.length - part.trimEnd().length);
    if (end <= (ends.at(-1) ?? 0)) continue;
    const joins = !HAS_WORD_RE.test(part) || ORDINAL_END_RE.test(previous);
    if (ends.length > 0 && joins) ends[ends.length - 1] = end;
    else ends.push(end);
    previous = part.trimEnd();
  }
  return ends;
}

/**
 * Whether the last sentence of a still-growing line is finished: a fullwidth
 * mark ends it at once, a Latin one only when whitespace follows it in the source.
 */
export function lastSentenceComplete(sentence: string, rawLine: string): boolean {
  if (!TERMINAL_RE.test(sentence) || ORDINAL_END_RE.test(sentence)) return false;
  return FULLWIDTH_TERMINAL_RE.test(sentence) || /\s$/u.test(rawLine);
}

/** Whether a chunk's text ends a sentence (a mark), as opposed to stopping at a clause or a split. */
export function endsSentence(text: string): boolean {
  return TERMINAL_RE.test(text.trimEnd());
}

/** A line that ends without a mark gets one, so the voice drops its pitch. */
export function closeUnit(text: string): string {
  if (!ENDS_IN_WORD_RE.test(text)) return text;
  const last = Array.from(text).at(-1) ?? "";
  return text + (HAN_KANA_RE.test(last) ? "。" : ".");
}

/**
 * Offset in `line` after which `projected[0, target)` has been read. The
 * projection only deletes characters (markers, URLs, collapsed spaces), so it
 * is a subsequence of its line: markup that closes right behind the sentence
 * mark stays on this side of the cut.
 */
export function sourceCut(line: string, projected: string, target: number): number {
  let at = 0;
  for (let read = 0; read < target && at < line.length; at++) {
    if (line[at] === projected[read]) read++;
  }
  while (at < line.length && CLOSER_RE.test(line[at] ?? "")) at++;
  const next = line.charCodeAt(at);
  return next >= 0xdc00 && next <= 0xdfff ? at + 1 : at;
}

/**
 * End index in `projected` of a clause long enough to cut at, or `undefined`:
 * the first one to open with (`opening`), else the last one before the waiting
 * text grew past {@link LONG_SENTENCE_TRIGGER_LENGTH}.
 */
export function clauseCut(projected: string, opening: boolean): number | undefined {
  const trigger = opening ? CLAUSE_CUT_TRIGGER_LENGTH : LONG_SENTENCE_TRIGGER_LENGTH;
  if (latinEquivalentLength(projected) < trigger) return undefined;
  let at = 0;
  let found: number | undefined;
  for (const unit of lineBreakUnits(projected)) {
    at += unit.length;
    const head = projected.slice(0, at).trimEnd();
    if (CLAUSE_END_RE.test(head) && latinEquivalentLength(head) >= CLAUSE_CUT_MIN_LENGTH) {
      if (opening) return head.length;
      found = head.length;
    }
  }
  return found;
}

/** Length of the head of `text` up to its last clause mark when that head is a full phrase, else all of `text`. */
function lastClauseEnd(text: string): number {
  let at = 0;
  let found = text.length;
  for (const unit of lineBreakUnits(text)) {
    at += unit.length;
    const head = text.slice(0, at).trimEnd();
    if (CLAUSE_END_RE.test(head) && latinEquivalentLength(head) >= CLAUSE_CUT_MIN_LENGTH) {
      found = head.length;
    }
  }
  return found;
}

/**
 * `text` in pieces of at most {@link MAX_CHUNK_LENGTH}, cut between words and
 * of about equal length, so no piece is a few words that the voice would
 * speak as a stub; a piece ends at its last clause mark when that leaves a full phrase.
 */
export function splitLongText(text: string): string[] {
  const total = latinEquivalentLength(text);
  if (total <= MAX_CHUNK_LENGTH) return [text];
  const count = Math.ceil(total / MAX_CHUNK_LENGTH);
  const share = Math.ceil(total / count);
  const pieces: string[] = [];
  let current = "";
  for (const unit of lineBreakUnits(text)) {
    const limit = pieces.length === count - 1 ? MAX_CHUNK_LENGTH : share;
    if (current !== "" && latinEquivalentLength(current + unit) > limit) {
      const cut = lastClauseEnd(current);
      pieces.push(current.slice(0, cut).trim());
      current = current.slice(cut);
    }
    current += unit;
  }
  if (current.trim() !== "") pieces.push(current.trim());
  return pieces;
}
