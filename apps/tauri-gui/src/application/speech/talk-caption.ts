/**
 * What the user has heard of the answer, from the stream's frames and the player's reports:
 * the caption's spoken / unspoken split and the answer's line boundaries. A chunk names the
 * stretch of the message text it was cut from (`textStart..textEnd`, UTF-16 offsets into
 * `messageId`'s text); it counts as heard only once the player has finished it. Chunks of the
 * voice's own sentences (a status line, a filler: empty range) never move the mark. Swift twin:
 * the bookkeeping in `TalkModeController` / `TalkModeController+Stream`.
 */

import type { SpeechAudioFrame } from "./speech-frames.js";
import { isStaleChunk, segmentKeyOfChunk, turnOfChunk } from "./talk-stream-policy.js";

/** The state the talk screen draws its caption from. */
export interface TalkCaption {
  /** The message the heard text belongs to; null before the first answer chunk played. */
  messageId: string | null;
  /** UTF-16 end offset of the last chunk heard in full, within `spokenSegment`. */
  spokenEnd: number;
  /** The stretch of text (`<turn>.<segment>`) the heard mark is in. */
  spokenSegment: string;
  /** The stretch of text the runtime is sending audio for now. */
  receivingSegment: string;
  /** Where the chunks of `receivingSegment` end (UTF-16): the answer's lines. */
  chunkBoundaries: readonly number[];
  /** How much of the displayed answer the user has heard: the mark counts only inside the segment on screen. */
  heardEnd: number;
  /** The user's text waits behind the answer that is still running. */
  answerQueued: boolean;
}

export const EMPTY_CAPTION: TalkCaption = {
  messageId: null,
  spokenEnd: 0,
  spokenSegment: "",
  receivingSegment: "",
  chunkBoundaries: [],
  heardEnd: 0,
  answerQueued: false
};

export interface TalkCaptionTracker {
  /** A frame arrived; false = it belongs to an answer the user cut off and must not play. */
  received(frame: SpeechAudioFrame): boolean;
  /** The player finished the chunk; true when it moved the heard mark (an answer chunk). */
  played(chunkId: string): boolean;
  /** The runtime interrupted the turn: what is buffered is gone, the heard mark stays. */
  interruptedByRuntime(): void;
  /** The user cut the answer off here: its late frames are stale from now on. */
  interruptedByUser(): void;
  /** The user's text was queued behind the answer of the newest turn. */
  queuedBehindNewestTurn(): void;
  /** Whether audio of any chunk is on its way or playing (first frame seen, not played yet). */
  hasChunksInFlight(): boolean;
  caption(): TalkCaption;
  reset(): void;
}

export function createTalkCaptionTracker(): TalkCaptionTracker {
  let caption = EMPTY_CAPTION;
  const chunkEnds = new Map<string, number>();
  const chunkMessages = new Map<string, string>();
  const cues = new Set<string>();
  const inFlight = new Set<string>();
  let highestTurn: number | null = null;
  let interruptedTurn: number | null = null;
  let queuedBehindTurn: number | null = null;

  const set = (patch: Partial<TalkCaption>): void => {
    const next = { ...caption, ...patch };
    next.heardEnd = next.spokenSegment === next.receivingSegment ? next.spokenEnd : 0;
    caption = next;
  };

  const dropBuffered = (): void => {
    inFlight.clear();
    cues.clear();
    chunkEnds.clear();
    chunkMessages.clear();
    set({ chunkBoundaries: [] });
  };

  return {
    received(frame) {
      if (isStaleChunk(frame.chunkId, interruptedTurn)) return false;
      const turn = turnOfChunk(frame.chunkId);
      if (turn !== null) {
        highestTurn = Math.max(highestTurn ?? turn, turn);
        if (caption.answerQueued && turn > (queuedBehindTurn ?? Number.NEGATIVE_INFINITY)) {
          set({ answerQueued: false });
        }
      }
      if (frame.textEnd <= frame.textStart) {
        cues.add(frame.chunkId);
      } else {
        const key = segmentKeyOfChunk(frame.chunkId);
        if (key !== caption.receivingSegment) set({ receivingSegment: key, chunkBoundaries: [] });
        if (!chunkEnds.has(frame.chunkId)) {
          set({ chunkBoundaries: [...caption.chunkBoundaries, frame.textEnd] });
        }
        chunkEnds.set(frame.chunkId, frame.textEnd);
        if (frame.messageId !== undefined) chunkMessages.set(frame.chunkId, frame.messageId);
      }
      inFlight.add(frame.chunkId);
      return true;
    },
    played(chunkId) {
      inFlight.delete(chunkId);
      if (cues.delete(chunkId)) return false;
      const end = chunkEnds.get(chunkId);
      const messageId = chunkMessages.get(chunkId);
      chunkEnds.delete(chunkId);
      chunkMessages.delete(chunkId);
      set({
        spokenSegment: segmentKeyOfChunk(chunkId),
        spokenEnd: end ?? caption.spokenEnd,
        messageId: messageId ?? caption.messageId
      });
      return true;
    },
    interruptedByRuntime: dropBuffered,
    interruptedByUser() {
      interruptedTurn = highestTurn;
      dropBuffered();
    },
    queuedBehindNewestTurn() {
      queuedBehindTurn = highestTurn;
      set({ answerQueued: true });
    },
    hasChunksInFlight: () => inFlight.size > 0,
    caption: () => caption,
    reset() {
      chunkEnds.clear();
      chunkMessages.clear();
      cues.clear();
      inFlight.clear();
      highestTurn = null;
      interruptedTurn = null;
      queuedBehindTurn = null;
      caption = EMPTY_CAPTION;
    }
  };
}
