/**
 * The only module that touches `sherpa-onnx-node`: lazy load, engine configs
 * and one generation call. The package ships an N-API addon plus its own
 * onnxruntime; it coexists with `onnxruntime-node` in one process because the
 * two dylibs carry different install names and resolve two-level.
 */

import { availableParallelism } from "node:os";
import type { GeneratedAudio, OfflineTts, OfflineTtsConfig } from "sherpa-onnx-node";
import { kokoroFiles, supertonicFiles } from "./speech-model-paths.js";
import type { SpeechAudioChunk, SpeechEngineId } from "./speech-types.js";

export type SherpaModule = typeof import("sherpa-onnx-node");

/** Resolves the native module; injected in tests. */
export type SherpaLoader = () => Promise<SherpaModule>;

/**
 * Engine threads: half the cores so the agent loop and the clients keep theirs,
 * at most four (TTS speed stops scaling there on the Apple-silicon runs).
 * @provenance design
 */
const MAX_ENGINE_THREADS = 4;

/**
 * Supertonic denoising steps: the speed / quality middle the sherpa tests use.
 * @provenance external
 */
const SUPERTONIC_NUM_STEPS = 5;

/**
 * Kokoro's pause between sentences, as in the sherpa Chinese + English example.
 * @provenance external
 */
const KOKORO_SILENCE_SCALE = 0.2;

/**
 * Engines always speak at their own pace; the listener's pace is a playback
 * rate the client applies with a pitch-preserving time-stretch (`rate` on
 * audio frames). Asked for more than 1x, Supertonic cuts a sentence's last
 * sounds: of 16 German syntheses at 1.5x, 14 ended abruptly, came out silent
 * or clipped (peak 1.19), and at 1.2x most ends were cut mid-phoneme; at 1x
 * the tails fade to 1-3 % of the peak. More denoising steps do not help.
 * @provenance measured
 */
const ENGINE_PACE = 1;

export function engineThreads(cores = availableParallelism()): number {
  return Math.max(1, Math.min(MAX_ENGINE_THREADS, Math.floor(cores / 2)));
}

export const loadSherpa: SherpaLoader = async () => {
  const loaded = await import("sherpa-onnx-node");
  return (loaded as { default?: SherpaModule }).default ?? loaded;
};

/** One sentence per progress callback, so cancellation can land between sentences. */
export function ttsConfig(
  engine: SpeechEngineId,
  dir: string,
  numThreads: number
): OfflineTtsConfig {
  const common = { numThreads, provider: "cpu", debug: false };
  if (engine === "supertonic") {
    return { model: { ...common, supertonic: supertonicFiles(dir) }, maxNumSentences: 1 };
  }
  const { ruleFsts, ...kokoro } = kokoroFiles(dir);
  return {
    model: { ...common, kokoro },
    maxNumSentences: 1,
    ...(ruleFsts ? { ruleFsts } : {})
  };
}

export interface GenerateParams {
  engine: SpeechEngineId;
  text: string;
  sid: number;
  /** Supertonic's language input. */
  lang: string;
  /** Returning `false` asks the engine to stop; engines that ignore it run the request out. */
  onChunk: (chunk: SpeechAudioChunk) => boolean;
}

export function generate(
  sherpa: SherpaModule,
  tts: OfflineTts,
  params: GenerateParams
): Promise<GeneratedAudio> {
  const options =
    params.engine === "supertonic"
      ? {
          sid: params.sid,
          speed: ENGINE_PACE,
          numSteps: SUPERTONIC_NUM_STEPS,
          extra: { lang: params.lang }
        }
      : { sid: params.sid, speed: ENGINE_PACE, silenceScale: KOKORO_SILENCE_SCALE };
  return tts.generateAsync({
    text: params.text,
    enableExternalBuffer: true,
    generationConfig: new sherpa.GenerationConfig(options),
    onProgress: ({ samples }) => {
      // The engine owns the buffer once the callback returns.
      return params.onChunk({ samples: Float32Array.from(samples), sampleRate: tts.sampleRate })
        ? 1
        : 0;
    }
  });
}
