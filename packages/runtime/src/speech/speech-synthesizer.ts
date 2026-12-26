/**
 * The speech plane's synthesizer: routes a request to an engine, creates that
 * engine once on first use, and runs one request at a time per engine.
 * Callers see only `SpeechSynthesizer`; where the native code runs stays here.
 */

import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import {
  engineThreads,
  generate,
  loadSherpa,
  ttsConfig,
  type SherpaLoader,
  type SherpaModule
} from "./sherpa-native.js";
import { resolveSpeechModelDir } from "./speech-model-paths.js";
import { routeSpeech, supertonicLanguage } from "./speech-routing.js";
import {
  SPEECH_ENGINE_IDS,
  type SpeechAudioChunk,
  type SpeechAvailability,
  type SpeechEngineId,
  type SpeechSynthesizer,
  type SynthesisOutcome,
  type SynthesisRequest
} from "./speech-types.js";
import { resolveSpeechVoice } from "./speech-voices.js";

type Tts = Awaited<ReturnType<SherpaModule["OfflineTts"]["createAsync"]>>;

export interface SpeechSynthesizerOptions {
  /** Test seam: replaces the lazy `sherpa-onnx-node` import. */
  loadNative?: SherpaLoader;
  env?: NodeJS.ProcessEnv;
  numThreads?: number;
}

interface EngineSlot {
  tts: Promise<Tts> | undefined;
  /** Settles when the request ahead has stopped inside the native engine. */
  tail: Promise<void>;
}

interface SynthesisEngines {
  env: NodeJS.ProcessEnv;
  engineFor(engine: SpeechEngineId, dir: string): Promise<{ sherpa: SherpaModule; tts: Tts }>;
}

async function runSynthesis(
  engines: SynthesisEngines,
  request: SynthesisRequest,
  onChunk: (chunk: SpeechAudioChunk) => void,
  signal: AbortSignal,
  markNativeDone: (native: Promise<unknown>) => void
): Promise<SynthesisOutcome> {
  const route = routeSpeech(request.text, request.lang);
  const engine = request.engine ?? route.engine;
  const lang = request.engine === "supertonic" ? supertonicLanguage(request.lang) : route.lang;
  const dir = resolveSpeechModelDir(engine, engines.env);
  if (dir === null) {
    return {
      status: "unavailable",
      engine,
      reason: "models_missing",
      detail: `speech models for ${engine} are not installed`
    };
  }
  if (signal.aborted) return { status: "cancelled", engine };
  let loaded: { sherpa: SherpaModule; tts: Tts };
  try {
    loaded = await engines.engineFor(engine, dir);
  } catch (error) {
    return {
      status: "unavailable",
      engine,
      reason: "native_unavailable",
      detail: unknownErrorMessage(error)
    };
  }
  const voice = resolveSpeechVoice(engine, request.voiceId);
  let samples = 0;
  let sampleRate = 0;
  const native = generate(loaded.sherpa, loaded.tts, {
    engine,
    text: request.text,
    sid: voice.sid,
    lang,
    onChunk: (chunk) => {
      if (signal.aborted) return false;
      samples += chunk.samples.length;
      sampleRate = chunk.sampleRate;
      onChunk(chunk);
      return true;
    }
  });
  markNativeDone(native);
  const cancelled = new Promise<"cancelled">((resolve) => {
    signal.addEventListener("abort", () => resolve("cancelled"), { once: true });
  });
  try {
    // An engine that ignores the stop request keeps running; the caller is released at once.
    const winner = await Promise.race([native.then(() => "done" as const), cancelled]);
    if (winner === "cancelled" || signal.aborted) return { status: "cancelled", engine };
    return { status: "done", engine, sampleRate, samples };
  } catch (error) {
    if (signal.aborted) return { status: "cancelled", engine };
    return { status: "failed", engine, message: unknownErrorMessage(error) };
  }
}

function speechAvailability(env: NodeJS.ProcessEnv): SpeechAvailability {
  const result = {} as SpeechAvailability;
  for (const engine of SPEECH_ENGINE_IDS) {
    const modelDir = resolveSpeechModelDir(engine, env);
    result[engine] = { available: modelDir !== null, modelDir };
  }
  return result;
}

export function createSpeechSynthesizer(options: SpeechSynthesizerOptions = {}): SpeechSynthesizer {
  const loadNative = options.loadNative ?? loadSherpa;
  const env = options.env ?? process.env;
  const numThreads = options.numThreads ?? engineThreads();
  const slots = new Map<SpeechEngineId, EngineSlot>();

  function slot(engine: SpeechEngineId): EngineSlot {
    let existing = slots.get(engine);
    if (!existing) {
      existing = { tts: undefined, tail: Promise.resolve() };
      slots.set(engine, existing);
    }
    return existing;
  }

  async function engineFor(
    engine: SpeechEngineId,
    dir: string
  ): Promise<{ sherpa: SherpaModule; tts: Tts }> {
    const sherpa = await loadNative();
    const entry = slot(engine);
    entry.tts ??= sherpa.OfflineTts.createAsync(ttsConfig(engine, dir, numThreads));
    try {
      return { sherpa, tts: await entry.tts };
    } catch (error) {
      entry.tts = undefined;
      throw error;
    }
  }

  return {
    async synthesize(request, onChunk, signal) {
      const engine = request.engine ?? routeSpeech(request.text, request.lang).engine;
      if (request.text.trim() === "") return { status: "done", engine, sampleRate: 0, samples: 0 };
      const entry = slot(engine);
      const previous = entry.tail;
      let release!: () => void;
      entry.tail = new Promise<void>((resolve) => {
        release = resolve;
      });
      let nativeStarted = false;
      try {
        await previous;
        return await runSynthesis({ env, engineFor }, request, onChunk, signal, (native) => {
          nativeStarted = true;
          native.then(release, release);
        });
      } finally {
        if (!nativeStarted) release();
      }
    },
    async prewarm(engine) {
      const dir = resolveSpeechModelDir(engine, env);
      if (dir === null) return;
      try {
        await engineFor(engine, dir);
      } catch (error) {
        noteSuppressedError("speech-synthesizer.prewarm", error, "best-effort");
      }
    },
    availability: () => speechAvailability(env),
    async dispose() {
      await Promise.all([...slots.values()].map((entry) => entry.tail));
      slots.clear();
    }
  };
}
