/** The speech plane's shared vocabulary: engines, requests, audio, outcomes. */

/** `supertonic`: 31 languages, no Chinese. `kokoro-zh`: Mandarin with English words. */
export type SpeechEngineId = "supertonic" | "kokoro-zh";

export const SPEECH_ENGINE_IDS: readonly SpeechEngineId[] = ["supertonic", "kokoro-zh"];

export interface SynthesisRequest {
  text: string;
  /** Forces an engine; otherwise {@link routeSpeech} picks one from the script. */
  engine?: SpeechEngineId;
  /** BCP-47 tag of the text (`de`, `pt-BR`); steers Supertonic's language input. */
  lang?: string;
  /** A catalog voice id (`speech-voices.ts`); a voice of another engine than the routed one is ignored. */
  voiceId?: string;
}

export interface SpeechAudioChunk {
  /** Mono PCM in [-1, 1]. */
  samples: Float32Array;
  sampleRate: number;
}

/** Why a request got no audio although it was well-formed. */
export type SpeechUnavailableReason = "models_missing" | "native_unavailable";

export type SynthesisOutcome =
  | { status: "done"; engine: SpeechEngineId; sampleRate: number; samples: number }
  | { status: "cancelled"; engine: SpeechEngineId }
  | {
      status: "unavailable";
      engine: SpeechEngineId;
      reason: SpeechUnavailableReason;
      detail: string;
    }
  | { status: "failed"; engine: SpeechEngineId; message: string };

export interface SpeechSynthesizer {
  /** Chunks reach `onChunk` as the engine produces them; requests to one engine run one at a time. */
  synthesize(
    request: SynthesisRequest,
    onChunk: (chunk: SpeechAudioChunk) => void,
    signal: AbortSignal
  ): Promise<SynthesisOutcome>;
  /** Which engines have their model files; never loads native code. */
  availability(): SpeechAvailability;
  /** Loads an engine ahead of its first request (no synthesis); a missing model or native module is ignored. */
  prewarm(engine: SpeechEngineId): Promise<void>;
  /** Drops loaded engines (memory) once nothing runs. */
  dispose(): Promise<void>;
}

export type SpeechAvailability = Record<
  SpeechEngineId,
  { available: boolean; modelDir: string | null }
>;
