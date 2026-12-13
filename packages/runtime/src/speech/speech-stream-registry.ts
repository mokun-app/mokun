/**
 * The runtime's open speech streams, bounded: a few per conversation and a few
 * overall, so a client that never closes one cannot pile up engine work.
 */

import { SpeechStream, type SpeechStreamOptions } from "./speech-stream.js";

/**
 * Streams one conversation may hold at once: its talk stream and a read-aloud.
 * @provenance design
 */
const MAX_STREAMS_PER_SESSION = 2;

/**
 * Streams the whole runtime may hold at once (conversations run in parallel).
 * @provenance design
 */
const MAX_STREAMS_TOTAL = 8;

export class SpeechRefusal extends Error {
  constructor(
    readonly code: "terms_required" | "too_many_streams" | "unavailable",
    message: string
  ) {
    super(message);
    this.name = "SpeechRefusal";
  }
}

export interface SpeechStreamRegistry {
  /** Opens a stream; refuses with `too_many_streams` beyond the bounds. */
  open(input: Omit<SpeechStreamOptions, "onClosed">): SpeechStream;
  get(streamId: string): SpeechStream | undefined;
  cancel(streamId: string): boolean;
  /** Ends every stream of a conversation (it closed, or its talk stopped). */
  closeSession(sessionId: string): void;
  size(): number;
}

export function createSpeechStreamRegistry(): SpeechStreamRegistry {
  const streams = new Map<string, SpeechStream>();
  const live = (stream: SpeechStream) => !stream.isClosed;
  return {
    open(input) {
      const all = [...streams.values()].filter(live);
      const ofSession = all.filter((stream) => stream.sessionId === input.sessionId);
      if (all.length >= MAX_STREAMS_TOTAL || ofSession.length >= MAX_STREAMS_PER_SESSION) {
        throw new SpeechRefusal("too_many_streams", "too many open speech streams");
      }
      const stream = new SpeechStream({
        ...input,
        onClosed: (closed) => streams.delete(closed.id)
      });
      streams.set(stream.id, stream);
      return stream;
    },
    get: (streamId) => streams.get(streamId),
    cancel(streamId) {
      const stream = streams.get(streamId);
      if (!stream) return false;
      stream.cancel("cancelled");
      return true;
    },
    closeSession(sessionId) {
      for (const stream of [...streams.values()]) {
        if (stream.sessionId === sessionId) stream.cancel("stopped");
      }
    },
    size: () => streams.size
  };
}
