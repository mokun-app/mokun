/**
 * Chunks to speech frames, in order: audio mode synthesizes each chunk and
 * streams its PCM; text mode only announces the words (the client has its own
 * voice). Read-aloud and a talk session share this queue; `abort` drops what
 * waits and stops the engine mid-chunk.
 */

import { noteSuppressedError } from "../utils/unknown-error.js";
import { endsSentence } from "./speech-chunk-text.js";
import { createSpeechEdgeTrimmer, type SpeechEdgeTrimmer } from "./speech-edge-trim.js";
import { traceSpeechChunk } from "./speech-trace.js";
import { routeSpeech } from "./speech-routing.js";
import type { SpeechStream } from "./speech-stream.js";
import type { SpeechSynthesizer } from "./speech-types.js";
import { floatToS16le } from "./speech-wire.js";
import type { SpeechOutputMode } from "../contracts/talk-state.js";

export interface PlaybackChunk {
  chunkId: string;
  text: string;
  /** UTF-16 range of the message text the chunk was cut from. */
  start: number;
  end: number;
  messageId?: string | undefined;
}

export interface PlaybackQueueOptions {
  stream: SpeechStream;
  synthesizer: SpeechSynthesizer;
  output: SpeechOutputMode;
  /** Read per chunk: a voice or pace change applies from the next one (pace rides the frames as `rate`). */
  voice: () => { voiceId?: string | undefined; speed?: number | undefined };
  /** Read per chunk: the language of the reply (BCP-47). */
  lang: () => string | undefined;
  /** A chunk gave no audio and never will (engine failed or unavailable, nothing synthesized): the client will not report it played. */
  onSkipped?: (chunkId: string) => void;
}

/** How a queue's run ended: the stream's end reason once everything enqueued was handled. */
export type PlaybackEnd = "done" | "unavailable" | "failed";

export interface SpeechPlaybackQueue {
  enqueue(chunk: PlaybackChunk): void;
  /** Drops queued chunks and stops the one being synthesized. */
  abort(): void;
  /**
   * Settles when everything enqueued so far has been sent. One bad chunk among
   * spoken ones is still `done`; only a run that spoke nothing reports why.
   */
  settled(): Promise<PlaybackEnd>;
}

function announceChunk(options: PlaybackQueueOptions, chunk: PlaybackChunk): void {
  const { stream } = options;
  const lang = options.lang();
  const route = routeSpeech(chunk.text, lang);
  stream.push({
    kind: "chunk",
    chunkId: chunk.chunkId,
    text: chunk.text,
    lang: route.lang === "na" ? (lang ?? route.lang) : route.lang,
    engine: route.engine,
    textStart: chunk.start,
    textEnd: chunk.end,
    ...(chunk.messageId ? { messageId: chunk.messageId } : {})
  });
}

/** Synthesizes one chunk into audio frames; "nothing" when the run was stopped. */
async function synthesizeChunk(
  options: PlaybackQueueOptions,
  chunk: PlaybackChunk,
  signal: AbortSignal,
  /** Called once the chunk's audio is complete, before its closing frame is sent. */
  noteSpoken: () => void
): Promise<"spoken" | "nothing" | Exclude<PlaybackEnd, "done">> {
  const { stream, synthesizer } = options;
  if (signal.aborted || stream.isClosed) return "nothing";
  const { voiceId, speed } = options.voice();
  const head = {
    chunkId: chunk.chunkId,
    format: "s16le" as const,
    channels: 1 as const,
    textStart: chunk.start,
    textEnd: chunk.end,
    ...(chunk.messageId ? { messageId: chunk.messageId } : {}),
    ...(speed && speed !== 1 ? { rate: speed } : {})
  };
  const lang = options.lang();
  let sampleRate = 0;
  let frames = 0;
  let trimmer: SpeechEdgeTrimmer | undefined;
  const send = (samples: Float32Array): void => {
    frames++;
    if (frames === 1) traceSpeechChunk("first_frame", chunk.chunkId);
    stream.push({ kind: "audio", sampleRate, ...head }, floatToS16le(samples));
  };
  traceSpeechChunk("synth_start", chunk.chunkId, { chars: chunk.text.length });
  const outcome = await synthesizer.synthesize(
    {
      text: chunk.text,
      ...(lang ? { lang } : {}),
      ...(voiceId ? { voiceId } : {})
    },
    (audio) => {
      sampleRate = audio.sampleRate;
      trimmer ??= createSpeechEdgeTrimmer(sampleRate);
      for (const samples of trimmer.push(audio.samples)) send(samples);
    },
    signal
  );
  traceSpeechChunk("synth_end", chunk.chunkId, { status: outcome.status, frames });
  if (outcome.status === "unavailable") return "unavailable";
  if (outcome.status === "failed") return "failed";
  if (outcome.status !== "done") return "nothing";
  if (sampleRate === 0) return "failed";
  const tail = trimmer?.finish(endsSentence(chunk.text));
  if (tail) send(tail);
  noteSpoken();
  stream.push({ kind: "audio", sampleRate, endOfChunk: true, ...head });
  return "spoken";
}

export function createSpeechPlaybackQueue(options: PlaybackQueueOptions): SpeechPlaybackQueue {
  const { output } = options;
  let epoch = new AbortController();
  let tail: Promise<void> = Promise.resolve();
  let spoken = 0;
  let lastFailure: Exclude<PlaybackEnd, "done"> | null = null;

  function skip(chunk: PlaybackChunk, reason: Exclude<PlaybackEnd, "done">): void {
    lastFailure = reason;
    options.onSkipped?.(chunk.chunkId);
  }

  async function synthesize(chunk: PlaybackChunk, signal: AbortSignal): Promise<void> {
    const result = await synthesizeChunk(options, chunk, signal, () => spoken++);
    if (result !== "spoken" && result !== "nothing") skip(chunk, result);
  }

  return {
    enqueue(chunk) {
      traceSpeechChunk("queued", chunk.chunkId);
      if (output === "text") return announceChunk(options, chunk);
      const signal = epoch.signal;
      tail = tail
        .then(() => synthesize(chunk, signal))
        .catch((error: unknown) => {
          noteSuppressedError("speech-playback-queue", error, "best-effort");
          if (!signal.aborted) skip(chunk, "failed");
        });
    },
    abort() {
      epoch.abort();
      epoch = new AbortController();
    },
    settled: async () => {
      await tail;
      return spoken === 0 && lastFailure ? lastFailure : "done";
    }
  };
}

export type { SpeechOutputMode };
