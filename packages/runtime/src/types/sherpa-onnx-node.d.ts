/**
 * Ambient types for `sherpa-onnx-node` (Apache-2.0, ships JSDoc only). Only the
 * text-to-speech and voice-activity surface the speech plane uses
 * (`speech/sherpa-native.ts`, `speech/talk/talk-vad.ts`).
 *
 * Shapes verified against sherpa-onnx-node@2.0.3 (`non-streaming-tts.js`,
 * `types.js`, the Supertonic keys read from the addon).
 */
declare module "sherpa-onnx-node" {
  export interface OfflineTtsSupertonicModelConfig {
    durationPredictor: string;
    textEncoder: string;
    vectorEstimator: string;
    vocoder: string;
    ttsJson: string;
    unicodeIndexer: string;
    voiceStyle: string;
  }

  export interface OfflineTtsKokoroModelConfig {
    model: string;
    voices: string;
    tokens: string;
    lexicon?: string;
    dictDir?: string;
    lang?: string;
  }

  export interface OfflineTtsConfig {
    model: {
      supertonic?: OfflineTtsSupertonicModelConfig;
      kokoro?: OfflineTtsKokoroModelConfig;
      numThreads?: number;
      provider?: string;
      debug?: boolean;
    };
    maxNumSentences?: number;
    silenceScale?: number;
    ruleFsts?: string;
  }

  export interface GenerationConfigOptions {
    sid?: number;
    speed?: number;
    numSteps?: number;
    silenceScale?: number;
    extra?: Record<string, string | number>;
  }

  export class GenerationConfig {
    constructor(options?: GenerationConfigOptions);
  }

  export interface TtsProgress {
    samples: Float32Array;
    progress: number;
  }

  export interface GeneratedAudio {
    samples: Float32Array;
    sampleRate: number;
  }

  export class OfflineTts {
    static createAsync(config: OfflineTtsConfig): Promise<OfflineTts>;
    readonly sampleRate: number;
    readonly numSpeakers: number;
    generateAsync(request: {
      text: string;
      enableExternalBuffer?: boolean;
      generationConfig?: GenerationConfig;
      onProgress?: (info: TtsProgress) => number | boolean | void;
    }): Promise<GeneratedAudio>;
  }

  export interface SileroVadModelConfig {
    model: string;
    threshold?: number;
    minSilenceDuration?: number;
    minSpeechDuration?: number;
    windowSize?: number;
    maxSpeechDuration?: number;
  }

  export interface VadConfig {
    sileroVad: SileroVadModelConfig;
    sampleRate: number;
    numThreads?: number;
    provider?: string;
    debug?: boolean | number;
  }

  export interface SpeechSegment {
    start: number;
    samples: Float32Array;
  }

  export class Vad {
    constructor(config: VadConfig, bufferSizeInSeconds: number);
    acceptWaveform(samples: Float32Array): void;
    isEmpty(): boolean;
    isDetected(): boolean;
    pop(): void;
    front(enableExternalBuffer?: boolean): SpeechSegment;
    flush(): void;
    reset(): void;
    clear(): void;
  }
}
