/**
 * Turns streamed assistant Markdown into speakable chunks, one per sentence or
 * so, as soon as the text allows: the first chunk leaves at the first sentence
 * end (or an early clause of a long first sentence), later ones are merged up
 * to a comfortable length. Each chunk carries the range of the source text it
 * covers; ranges tile the source, so cutting the history at `end` of the last
 * chunk that was played leaves exactly what the user heard.
 */

import { latinEquivalentLength } from "../utils/text-segmentation.js";
import { createSpeakableLineProjector } from "./speakable-text.js";
import {
  MAX_CHUNK_LENGTH,
  clauseCut,
  closeUnit,
  lastSentenceComplete,
  sentenceEnds,
  sourceCut,
  splitLongText
} from "./speech-chunk-text.js";

/**
 * Later chunks collect sentences up to this length before they go to the
 * engine: each chunk is synthesized alone, so every boundary resets the
 * intonation and costs the engine's fixed 0.2 s. Six seconds of speech at the
 * measured 17 characters per second; the voice then has seconds of audio
 * queued while the next chunk is read, since the engines synthesize at about
 * a tenth of real time.
 * @provenance derived 6 s * 17 characters per second
 */
const MIN_CHUNK_LENGTH = 100;

export interface SpeechChunk {
  /** Words to speak. */
  text: string;
  /** UTF-16 offsets into the concatenated deltas. */
  start: number;
  end: number;
}

export interface SpeechChunker {
  /** Feed the next text delta; returns the chunks that became speakable. */
  push(delta: string): SpeechChunk[];
  /** The turn ended: everything still waiting becomes chunks. */
  flush(): SpeechChunk[];
}

interface Unit {
  text: string;
  start: number;
  end: number;
}

interface SourceLine {
  text: string;
  offset: number;
  /** Source offset behind the line; -1 while it is still growing. */
  end: number;
}

/** The sentences ending at `ends` as units covering the source from `from` on. */
function sentenceUnits(
  projected: string,
  ends: readonly number[],
  line: SourceLine,
  closeLast: boolean,
  from: number
): Unit[] {
  let cursor = from;
  let textFrom = 0;
  return ends.map((end, index) => {
    const last = index === ends.length - 1;
    const text = projected.slice(textFrom, end).trim();
    textFrom = end;
    const unitEnd =
      last && line.end >= 0 ? line.end : line.offset + sourceCut(line.text, projected, end);
    const unit = { text: last && closeLast ? closeUnit(text) : text, start: cursor, end: unitEnd };
    cursor = unitEnd;
    return unit;
  });
}

/** One chunk for `units`; a text over the engine's limit is split between words, each piece ending at the source offset of its last word. */
function chunksOf(units: readonly Unit[], source: string): SpeechChunk[] {
  const start = (units[0] as Unit).start;
  const end = (units[units.length - 1] as Unit).end;
  const joined = units.map((unit) => unit.text).join(" ");
  const pieces = splitLongText(joined);
  if (pieces.length === 1) return [{ text: joined, start, end }];
  let from = start;
  let searchFrom = 0;
  return pieces.map((text, index) => {
    const at = joined.indexOf(text, searchFrom);
    searchFrom = at + text.length;
    const to =
      index === pieces.length - 1 ? end : Math.max(from, pieceEnd(units, source, searchFrom));
    const chunk = { text, start: from, end: to };
    from = to;
    return chunk;
  });
}

/** Source offset behind the word of the units' joined text that ends at `cut`. */
function pieceEnd(units: readonly Unit[], source: string, cut: number): number {
  let offset = 0;
  for (const unit of units) {
    const within = cut - offset;
    if (within <= unit.text.length) {
      if (within >= unit.text.length) return unit.end;
      return Math.min(
        unit.end,
        unit.start + sourceCut(source.slice(unit.start, unit.end), unit.text, within)
      );
    }
    offset += unit.text.length + 1;
  }
  return (units[units.length - 1] as Unit).end;
}

/**
 * Where the growing line can be cut: behind its certain sentences, else (while
 * nothing waits) at an early clause.
 */
function certainCuts(
  projected: string,
  rest: string,
  firstClause: { isFirst: boolean } | undefined
): number[] {
  const ends = sentenceEnds(projected);
  const lastStart = ends.at(-2) ?? 0;
  const lastDone = ends.length > 0 && lastSentenceComplete(projected.slice(lastStart), rest);
  const cuts = lastDone ? ends : ends.slice(0, -1);
  if (cuts.length === 0 && firstClause) {
    const clause = clauseCut(projected, firstClause.isFirst);
    if (clause !== undefined) return [clause];
  }
  return cuts;
}

/** How many waiting units the next later chunk takes; 0 while it is still too short to send. */
function mergedUnitCount(ready: readonly Unit[], final: boolean): number {
  let take = 1;
  let length = latinEquivalentLength((ready[0] as Unit).text);
  while (length < MIN_CHUNK_LENGTH && take < ready.length) {
    const next = latinEquivalentLength((ready[take] as Unit).text);
    if (length + next > MAX_CHUNK_LENGTH) break;
    length += next;
    take++;
  }
  return length < MIN_CHUNK_LENGTH && !final ? 0 : take;
}

export function createSpeechChunker(): SpeechChunker {
  let source = "";
  let lineStart = 0;
  let cursor = 0;
  let emittedAny = false;
  const projector = createSpeakableLineProjector();
  const ready: Unit[] = [];

  function addUnits(
    projected: string,
    ends: readonly number[],
    line: SourceLine,
    closeLast: boolean
  ): void {
    const units = sentenceUnits(projected, ends, line, closeLast, cursor);
    ready.push(...units);
    cursor = units.at(-1)?.end ?? cursor;
  }

  /** A line that is complete (or the last one at flush): all its sentences are units. */
  function consumeLine(text: string, offset: number, end: number): void {
    const projected = projector.push(text) ?? "";
    if (projected === "") return;
    addUnits(projected, sentenceEnds(projected), { text, offset, end }, true);
  }

  /** The growing last line: only sentences that are certain become units. */
  function consumePartialLine(): void {
    const rest = source.slice(lineStart);
    const projected = projector.clone().push(rest) ?? "";
    const firstClause = ready.length === 0 ? { isFirst: !emittedAny } : undefined;
    const cuts = certainCuts(projected, rest, firstClause);
    if (cuts.length === 0) return;
    const head = { text: rest, offset: lineStart, end: -1 };
    addUnits(projected, cuts, head, false);
    const consumed = cursor - lineStart;
    projector.push(rest.slice(0, consumed));
    lineStart = cursor;
  }

  function drain(final: boolean): SpeechChunk[] {
    const chunks: SpeechChunk[] = [];
    while (ready.length > 0) {
      const take = emittedAny ? mergedUnitCount(ready, final) : 1;
      if (take === 0) break;
      chunks.push(...chunksOf(ready.splice(0, take), source));
      emittedAny = true;
    }
    return chunks;
  }

  function consumeCompleteLines(): void {
    for (let nl = source.indexOf("\n", lineStart); nl >= 0; nl = source.indexOf("\n", lineStart)) {
      consumeLine(source.slice(lineStart, nl).replace(/\r$/u, ""), lineStart, nl + 1);
      lineStart = nl + 1;
    }
  }

  return {
    push(delta) {
      source += delta;
      consumeCompleteLines();
      consumePartialLine();
      return drain(false);
    },
    flush() {
      consumeCompleteLines();
      if (lineStart < source.length) {
        consumeLine(source.slice(lineStart), lineStart, source.length);
        lineStart = source.length;
      }
      return drain(true);
    }
  };
}
