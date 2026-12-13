/** The chunks a talk turn handed to the voice and what the client reported played of them. */

import type { PlayedMark } from "./talk-truncate.js";

export interface ChunkLedger {
  /** An answer chunk (its text range is `mark`), or the voice's own sentence (`null`). */
  sent(chunkId: string, mark: PlayedMark | null): void;
  /** The client played the chunk: which kind it was, `null` when it is unknown. An answer moves the heard mark. */
  settle(chunkId: string): "answer" | "cue" | null;
  /** The chunk will never reach the client (no audio came of it): settled without moving the heard mark. */
  skip(chunkId: string): "answer" | "cue" | null;
  /** A new turn, or a barge-in: nothing is outstanding. */
  reset(): void;
  readonly outstanding: number;
  /** The last answer chunk played, where a barge-in cuts the transcript. */
  readonly heard: PlayedMark | null;
}

export function createChunkLedger(): ChunkLedger {
  const marks = new Map<string, PlayedMark | null>();
  let outstanding = 0;
  let heard: PlayedMark | null = null;

  function release(chunkId: string): "answer" | "cue" | null {
    if (!marks.has(chunkId)) return null;
    const mark = marks.get(chunkId) ?? null;
    marks.delete(chunkId);
    outstanding = Math.max(0, outstanding - 1);
    return mark ? "answer" : "cue";
  }

  return {
    sent(chunkId, mark) {
      marks.set(chunkId, mark);
      outstanding++;
    },
    settle(chunkId) {
      const mark = marks.get(chunkId);
      const kind = release(chunkId);
      if (mark) heard = mark;
      return kind;
    },
    skip: release,
    reset() {
      marks.clear();
      outstanding = 0;
      heard = null;
    },
    get outstanding() {
      return outstanding;
    },
    get heard() {
      return heard;
    }
  };
}
