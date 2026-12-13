/**
 * Voice-activity detection for clients without on-device speech recognition:
 * sherpa-onnx's Silero VAD behind a small port, so the listener is testable
 * without the native module. A missing model or module is a result, never a throw.
 */

import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import { loadSherpa, type SherpaLoader } from "../sherpa-native.js";
import { resolveSpeechModelDir, vadModelFile } from "../speech-model-paths.js";

/** PCM rate of the audio route; Silero's native rate. @provenance contract */
export const VAD_SAMPLE_RATE = 16_000;

/**
 * Speech probability above which a window counts as speech (the sherpa-onnx example value).
 * @provenance external
 */
const VAD_THRESHOLD = 0.5;

/**
 * Silence that ends a speech segment. It is added to every spoken turn's
 * latency, so it is the shortest pause that still lets a speaker finish a clause.
 * @provenance design
 */
const MIN_SILENCE_SECONDS = 0.6;

/**
 * Shortest sound that counts as speech (the sherpa-onnx example value).
 * @provenance external
 */
const MIN_SPEECH_SECONDS = 0.25;

/**
 * Longest segment before the detector cuts it, so one monologue cannot grow without bound.
 * @provenance cap
 */
const MAX_SPEECH_SECONDS = 20;

/** Silero v5/v6 window at 16 kHz. @provenance external */
const VAD_WINDOW_SAMPLES = 512;

/**
 * Seconds of audio the detector's ring buffer holds.
 * @provenance cap
 */
const VAD_BUFFER_SECONDS = 30;

/**
 * Audio before a segment's detected start that goes with it. Silero marks speech only after a
 * few windows of it: a German question's segment began 178 ms (2848 samples) after the spoken
 * onset, and whisper then lost its first word; 0.3 s restored it (Mokun Linux VM, silero v5).
 * @provenance measured
 */
const PRE_ROLL_SAMPLES = Math.round(0.3 * VAD_SAMPLE_RATE);

/**
 * The raw audio a segment can reach back into: the longest segment plus its pre-roll.
 * @provenance derived
 */
const HISTORY_SAMPLES = (MAX_SPEECH_SECONDS + 1) * VAD_SAMPLE_RATE + PRE_ROLL_SAMPLES;

/** Recent raw samples by absolute index, so a segment can start a little before its detection. */
function createHistory() {
  let buffer = new Float32Array(0);
  let first = 0;
  return {
    append(samples: Float32Array): void {
      const joined = new Float32Array(buffer.length + samples.length);
      joined.set(buffer, 0);
      joined.set(samples, buffer.length);
      const drop = Math.max(0, joined.length - HISTORY_SAMPLES);
      buffer = joined.subarray(drop);
      first += drop;
    },
    /** The samples in [from, to) that are still held. */
    slice(from: number, to: number): Float32Array {
      const start = Math.max(from, first) - first;
      const end = Math.max(start, Math.min(to, first + buffer.length) - first);
      return buffer.slice(start, end);
    }
  };
}

/** A detected segment with the audio just before its start, which holds the spoken onset. */
function withPreRoll(
  history: ReturnType<typeof createHistory>,
  segment: { start: number; samples: Float32Array }
): Float32Array {
  const before = history.slice(segment.start - PRE_ROLL_SAMPLES, segment.start);
  if (before.length === 0) return Float32Array.from(segment.samples);
  const joined = new Float32Array(before.length + segment.samples.length);
  joined.set(before, 0);
  joined.set(segment.samples, before.length);
  return joined;
}

export interface VadPort {
  accept(samples: Float32Array): void;
  /** True while the latest audio is inside speech. */
  speaking(): boolean;
  /** Finished speech segments, oldest first; each is returned once. */
  takeSegments(): Float32Array[];
  /** Ends the open segment (the stream stopped). */
  flush(): void;
}

export type VadOutcome =
  | { status: "ready"; vad: VadPort }
  | { status: "unavailable"; detail: string };

export interface VadOptions {
  env?: NodeJS.ProcessEnv;
  /** Test seam: replaces the lazy `sherpa-onnx-node` import. */
  loadNative?: SherpaLoader;
}

export async function createVad(options: VadOptions = {}): Promise<VadOutcome> {
  const dir = resolveSpeechModelDir("vad", options.env);
  if (dir === null) return { status: "unavailable", detail: "the VAD model is not installed" };
  try {
    const sherpa = await (options.loadNative ?? loadSherpa)();
    const detector = new sherpa.Vad(
      {
        sileroVad: {
          model: vadModelFile(dir),
          threshold: VAD_THRESHOLD,
          minSilenceDuration: MIN_SILENCE_SECONDS,
          minSpeechDuration: MIN_SPEECH_SECONDS,
          maxSpeechDuration: MAX_SPEECH_SECONDS,
          windowSize: VAD_WINDOW_SAMPLES
        },
        sampleRate: VAD_SAMPLE_RATE,
        numThreads: 1,
        debug: false
      },
      VAD_BUFFER_SECONDS
    );
    const history = createHistory();
    const drain = (): Float32Array[] => {
      const segments: Float32Array[] = [];
      while (!detector.isEmpty()) {
        segments.push(withPreRoll(history, detector.front(false)));
        detector.pop();
      }
      return segments;
    };
    let pending: Float32Array[] = [];
    return {
      status: "ready",
      vad: {
        accept(samples) {
          history.append(samples);
          detector.acceptWaveform(samples);
          pending.push(...drain());
        },
        speaking: () => detector.isDetected(),
        takeSegments() {
          const out = pending;
          pending = [];
          return out;
        },
        flush() {
          try {
            detector.flush();
            pending.push(...drain());
          } catch (error) {
            noteSuppressedError("talk-vad.flush", error, "best-effort");
          }
        }
      }
    };
  } catch (error) {
    return { status: "unavailable", detail: unknownErrorMessage(error) };
  }
}
