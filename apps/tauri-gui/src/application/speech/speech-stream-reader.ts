/**
 * Reads one speech stream through the shell: bytes in, decoded frames out. A read-aloud
 * stream is read once (the runtime cancels it when its reader leaves); a talk stream is read
 * again after a drop for as long as the runtime keeps the session (`reconnectDelay`: about
 * 20 s), and only then given up. Swift twin: `TalkModeController+Stream.runStream`.
 */

import { isRetryableFailure, reconnectDelay, RECONNECT_GRACE_MS } from "./talk-stream-policy.js";
import { SpeechFrameError, createSpeechFrameDecoder, type SpeechFrame } from "./speech-frames.js";
import type { SpeechStreamHandle, SpeechTransport } from "../../domain/speech-transport.js";

/** How a stream read finished for good. */
export type SpeechStreamEnding =
  /** The runtime's own `end` frame: its `reason`. */
  | { kind: "end"; reason: string }
  /** The body ended without an `end` frame (a read-aloud stream finishing). */
  | { kind: "drained" }
  /** The caller cancelled. */
  | { kind: "cancelled" }
  /** The connection broke and could not be restored, or the body was not a speech stream. */
  | { kind: "lost" };

export interface SpeechStreamReaderOptions {
  transport: SpeechTransport;
  connectionId: string;
  streamId: string;
  /** Read again after a drop (talk); false = a drop ends the read (read-aloud). */
  reconnect: boolean;
  onFrame(frame: SpeechFrame): void;
  /** Injected for tests. */
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export interface SpeechStreamReader {
  /** Settles with how the read ended; never rejects. */
  finished: Promise<SpeechStreamEnding>;
  cancel(): void;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export function readSpeechStream(options: SpeechStreamReaderOptions): SpeechStreamReader {
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? Date.now;
  let cancelled = false;
  let handle: SpeechStreamHandle | null = null;

  async function run(): Promise<SpeechStreamEnding> {
    let lostAt: number | null = null;
    let attempt = 0;
    while (!cancelled) {
      const connectedAt = now();
      const decoder = createSpeechFrameDecoder();
      let ending: SpeechStreamEnding | null = null;
      let broken = false;
      handle = options.transport.openStream(options.connectionId, options.streamId, (bytes) => {
        if (ending !== null || broken) return;
        try {
          for (const frame of decoder.push(bytes)) {
            if (ending !== null) return;
            if (frame.kind === "end") ending = { kind: "end", reason: frame.reason };
            options.onFrame(frame);
          }
        } catch (error) {
          if (!(error instanceof SpeechFrameError)) throw error;
          broken = true;
          handle?.cancel();
        }
      });
      const result = await handle.finished;
      if (cancelled) return { kind: "cancelled" };
      if (ending !== null) return ending;
      if (broken) return { kind: "lost" };
      if (result.outcome === "cancelled") return { kind: "cancelled" };
      if (result.outcome === "ended" && !options.reconnect) return { kind: "drained" };
      if (
        result.outcome === "failed" &&
        !(options.reconnect && isRetryableFailure(result.failure))
      ) {
        return { kind: "lost" };
      }
      // A connection that held longer than the grace window starts a new count.
      if (now() - connectedAt > RECONNECT_GRACE_MS) {
        lostAt = null;
        attempt = 0;
      }
      const began: number = lostAt ?? now();
      lostAt = began;
      const pause = reconnectDelay(attempt, now() - began);
      if (pause === null) return { kind: "lost" };
      attempt += 1;
      await sleep(pause);
    }
    return { kind: "cancelled" };
  }

  return {
    finished: run(),
    cancel() {
      cancelled = true;
      handle?.cancel();
    }
  };
}
