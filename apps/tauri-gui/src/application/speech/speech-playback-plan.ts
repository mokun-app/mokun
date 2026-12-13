/**
 * Pure bookkeeping of the speech player: when queued audio may start, and when a chunk has
 * been heard. A chunk is played once every buffer of it has finished on the audio clock and
 * the runtime has sent its closing frame (`endOfChunk`). Swift twins:
 * `TalkTurnPolicy.shouldStartPlayback` and `SpeechChunkLedger`.
 */

/**
 * Audio a burst collects before it starts playing: the next frame is then already there, so
 * the voice does not stutter on a tiny first buffer. @provenance design — a few frames of the
 * engines' synthesis cadence, the Mac's `startBuffer`.
 */
export const START_BUFFER_SECONDS = 0.15;

/** Lead between "now" and the first sample of a burst, so the first buffer is not clipped. @provenance design */
export const START_LEAD_SECONDS = 0.04;

/** Whether queued audio may start playing: enough of it, or its chunk is complete. */
export function shouldStartPlayback(bufferedSeconds: number, chunkClosed: boolean): boolean {
  return chunkClosed || bufferedSeconds >= START_BUFFER_SECONDS;
}

export interface ChunkLedger {
  /** One buffer of the chunk went onto the audio clock. */
  scheduled(chunkId: string): void;
  /** The closing frame arrived; true when every buffer had already played (the chunk is done). */
  closed(chunkId: string): boolean;
  /** One buffer finished playing; true when that completes the chunk. */
  finished(chunkId: string): boolean;
  /** Forgets a chunk whose audio never played: it must not complete. */
  discard(chunkId: string): void;
  reset(): void;
}

export function createChunkLedger(): ChunkLedger {
  const entries = new Map<string, { scheduled: number; finished: number; closed: boolean }>();
  const entry = (chunkId: string) => {
    let found = entries.get(chunkId);
    if (!found) {
      found = { scheduled: 0, finished: 0, closed: false };
      entries.set(chunkId, found);
    }
    return found;
  };
  const completeIfPlayed = (chunkId: string): boolean => {
    const found = entries.get(chunkId);
    if (!found || !found.closed || found.finished < found.scheduled) return false;
    entries.delete(chunkId);
    return true;
  };
  return {
    scheduled(chunkId) {
      entry(chunkId).scheduled += 1;
    },
    closed(chunkId) {
      entry(chunkId).closed = true;
      return completeIfPlayed(chunkId);
    },
    finished(chunkId) {
      entry(chunkId).finished += 1;
      return completeIfPlayed(chunkId);
    },
    discard(chunkId) {
      entries.delete(chunkId);
    },
    reset() {
      entries.clear();
    }
  };
}
