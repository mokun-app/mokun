/**
 * The runtime's ears for clients that cannot recognize speech themselves:
 * 16 kHz PCM comes in 100–300 ms at a time, the VAD cuts speech segments, each
 * finished segment is transcribed and goes in as the user's turn. Speech that
 * starts while the answer is spoken and lasts long enough is a barge-in;
 * shorter sounds ("mhm") are dropped.
 */

import { noteSuppressedError } from "../../utils/unknown-error.js";
import { pcm16ToWav, s16leToFloat } from "../speech-wire.js";
import { VAD_SAMPLE_RATE, type VadPort } from "./talk-vad.js";
import type { TalkSession } from "./talk-types.js";

/**
 * Speech this long over the spoken answer counts as the user taking the turn;
 * below it a backchannel does not cancel the answer.
 * @provenance design
 */
export const BARGE_IN_MIN_SECONDS = 0.5;

export interface TalkListener {
  /** Little-endian signed 16-bit mono PCM at 16 kHz. */
  feed(pcm: Buffer): void;
  /** Settles when the segments heard so far are transcribed and submitted. */
  idle(): Promise<void>;
  stop(): void;
}

export interface HeardUtterance {
  text: string;
  /** The spoken language the engine detected; absent when it could not tell. */
  locale?: string;
}

export interface TalkListenerOptions {
  session: TalkSession;
  vad: VadPort;
  /**
   * Speech to text for one utterance (a mono 16 kHz WAV), with the language the engine heard. The
   * app's display language is no hint: people speak to it in whatever language they talk in.
   */
  transcribe: (wav: Buffer) => Promise<HeardUtterance>;
}

export function createTalkListener(options: TalkListenerOptions): TalkListener {
  const { session, vad } = options;
  let speechRunSamples = 0;
  let stopped = false;
  let tail: Promise<void> = Promise.resolve();

  async function transcribeAndSubmit(segment: Float32Array): Promise<void> {
    const pcm = Buffer.alloc(segment.length * 2);
    segment.forEach((sample, index) => {
      pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sample)) * 0x7fff), index * 2);
    });
    const heard = await options.transcribe(pcm16ToWav(pcm, VAD_SAMPLE_RATE));
    const text = heard.text.trim();
    // The answer is spoken in the language the user spoke; the talk locale covers an undetected one.
    if (!stopped && text !== "") await session.submit(text, heard.locale || session.state().locale);
  }

  function onSegment(segment: Float32Array): void {
    // A segment that ended while the answer still played was a backchannel: no barge-in took it.
    if (session.state().phase === "speaking") return;
    tail = tail
      .then(() => transcribeAndSubmit(segment))
      .catch((error: unknown) => noteSuppressedError("talk-listener.transcribe", error));
  }

  return {
    feed(pcm) {
      if (stopped) return;
      const samples = s16leToFloat(pcm);
      vad.accept(samples);
      speechRunSamples = vad.speaking() ? speechRunSamples + samples.length : 0;
      if (
        speechRunSamples >= BARGE_IN_MIN_SECONDS * VAD_SAMPLE_RATE &&
        session.state().phase === "speaking"
      ) {
        session
          .interrupt("barge_in")
          .catch((error: unknown) => noteSuppressedError("talk-listener.interrupt", error));
      }
      for (const segment of vad.takeSegments()) onSegment(segment);
    },
    idle: () => tail,
    stop() {
      stopped = true;
      vad.flush();
    }
  };
}
