/**
 * Streamed assistant text to speakable chunks. The store's `streamingText` is
 * the display-sanitized answer of the current model call and grows by
 * appending; it resets between calls (a tool pause) and at the end of a turn.
 * Each such stretch is one segment with its own chunker, so chunk offsets
 * index the text of one stored assistant message. A rewrite inside a segment
 * (the display sanitizer may change a tail) swaps the unspoken rest for the new
 * text and never speaks the spoken part again.
 */

import { createSpeechChunker, type SpeechChunk, type SpeechChunker } from "../speech-chunker.js";

export interface FedChunk {
  chunk: SpeechChunk;
  segment: number;
  /** Position of the chunk within its segment. */
  ordinal: number;
}

export interface SegmentRecord {
  index: number;
  /** The streamed text of the segment as last seen. */
  text: string;
}

export interface SegmentFeed {
  /** The store's current `streamingText`; returns the chunks that became speakable. */
  update(streamingText: string | null): FedChunk[];
  /** The turn ended: whatever waits in the open segment becomes chunks. */
  finish(): FedChunk[];
  segments(): readonly SegmentRecord[];
  /** Forgets every segment (a new turn). */
  reset(): void;
}

interface OpenSegment {
  index: number;
  text: string;
  chunker: SpeechChunker;
  emitted: number;
  /** Where the chunker's text starts within `text`: everything before it was handed to the voice. */
  base: number;
  /** End of the last chunk handed to the voice, in `text`. */
  spokenEnd: number;
}

export function createSegmentFeed(): SegmentFeed {
  let nextIndex = 0;
  let open: OpenSegment | null = null;
  let records: SegmentRecord[] = [];

  const tag = (segment: OpenSegment, chunks: SpeechChunk[]): FedChunk[] =>
    chunks.map((entry) => {
      const chunk = { ...entry, start: entry.start + segment.base, end: entry.end + segment.base };
      segment.spokenEnd = Math.max(segment.spokenEnd, chunk.end);
      return { chunk, segment: segment.index, ordinal: segment.emitted++ };
    });

  function close(): FedChunk[] {
    if (!open) return [];
    const done = tag(open, open.chunker.flush());
    open = null;
    return done;
  }

  function begin(): OpenSegment {
    const segment: OpenSegment = {
      index: nextIndex++,
      text: "",
      chunker: createSpeechChunker(),
      emitted: 0,
      base: 0,
      spokenEnd: 0
    };
    records.push({ index: segment.index, text: "" });
    open = segment;
    return segment;
  }

  function grow(segment: OpenSegment, text: string): FedChunk[] {
    const delta = text.slice(segment.text.length);
    segment.text = text;
    const record = records.find((entry) => entry.index === segment.index);
    if (record) record.text = text;
    return delta === "" ? [] : tag(segment, segment.chunker.push(delta));
  }

  /** The segment's text changed other than by appending: only what was not yet spoken is chunked again. */
  function rewrite(segment: OpenSegment, text: string): FedChunk[] {
    segment.base = Math.min(segment.spokenEnd, text.length);
    segment.chunker = createSpeechChunker();
    segment.text = text.slice(0, segment.base);
    return grow(segment, text);
  }

  return {
    update(streamingText) {
      const text = streamingText ?? "";
      if (open && text !== "") {
        return text.startsWith(open.text) ? grow(open, text) : rewrite(open, text);
      }
      const finished = close();
      if (text === "") return finished;
      return [...finished, ...grow(begin(), text)];
    },
    finish: close,
    segments: () => records,
    reset() {
      open = null;
      records = [];
      nextIndex = 0;
    }
  };
}
