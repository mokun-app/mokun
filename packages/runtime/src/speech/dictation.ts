/**
 * Dictation: one recorded utterance (16 kHz s16le PCM) to text, for a client that has no
 * recognizer of its own. The voice-activity detector cuts the speech out first, so silence or
 * room noise never reaches whisper (which answers silence with an invented sentence); without a
 * detector the whole recording is transcribed.
 */

import { pcm16ToWav, s16leToFloat } from "./speech-wire.js";
import type { HeardUtterance } from "./talk/talk-listener.js";
import { VAD_SAMPLE_RATE, type VadOutcome } from "./talk/talk-vad.js";

/**
 * Longest recording one dictation takes (about 131 s of 16 kHz s16le); a client stops there.
 * @provenance cap
 */
export const MAX_DICTATION_BYTES = 4 * 1024 * 1024;

/** Samples fed to the detector at a time: one second, so its ring buffer never overflows. */
const VAD_FEED_SAMPLES = VAD_SAMPLE_RATE;

export interface DictationPorts {
  createVad: () => Promise<VadOutcome>;
  transcribe: (wav: Buffer) => Promise<HeardUtterance>;
}

function toPcm(samples: Float32Array): Buffer {
  const pcm = Buffer.alloc(samples.length * 2);
  samples.forEach((sample, index) => {
    pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sample)) * 0x7fff), index * 2);
  });
  return pcm;
}

function speechSegments(pcm: Buffer, outcome: VadOutcome): Buffer[] {
  if (outcome.status !== "ready") return [pcm];
  const samples = s16leToFloat(pcm);
  const segments: Float32Array[] = [];
  for (let at = 0; at < samples.length; at += VAD_FEED_SAMPLES) {
    outcome.vad.accept(samples.subarray(at, at + VAD_FEED_SAMPLES));
    segments.push(...outcome.vad.takeSegments());
  }
  outcome.vad.flush();
  segments.push(...outcome.vad.takeSegments());
  return segments.map(toPcm);
}

export async function dictate(pcm: Buffer, ports: DictationPorts): Promise<HeardUtterance> {
  const segments = speechSegments(pcm, await ports.createVad());
  const parts: string[] = [];
  let locale: string | undefined;
  for (const segment of segments) {
    const heard = await ports.transcribe(pcm16ToWav(segment, VAD_SAMPLE_RATE));
    const text = heard.text.trim();
    if (text === "") continue;
    parts.push(text);
    locale ??= heard.locale;
  }
  return locale ? { text: parts.join(" "), locale } : { text: parts.join(" ") };
}
