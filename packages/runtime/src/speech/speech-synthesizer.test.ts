import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SherpaModule } from "./sherpa-native.js";
import { createSpeechSynthesizer } from "./speech-synthesizer.js";
import type { SpeechAudioChunk } from "./speech-types.js";

const SUPERTONIC = [
  "duration_predictor.int8.onnx",
  "text_encoder.int8.onnx",
  "vector_estimator.int8.onnx",
  "vocoder.int8.onnx",
  "tts.json",
  "unicode_indexer.bin",
  "voice.bin"
];
const KOKORO = [
  "model.int8.onnx",
  "voices.bin",
  "tokens.txt",
  "lexicon-us-en.txt",
  "lexicon-zh.txt"
];

function stageModels(root: string): void {
  for (const [engine, files] of [
    ["supertonic", SUPERTONIC],
    ["kokoro-zh", KOKORO]
  ] as const) {
    mkdirSync(path.join(root, engine), { recursive: true });
    for (const file of files) writeFileSync(path.join(root, engine, file), "x");
  }
}

interface Generation {
  text: string;
  options: Record<string, unknown>;
  progress: (info: { samples: Float32Array; progress: number }) => number | boolean | void;
  finish: () => void;
}

/** A sherpa stand-in whose generations stay open until the test finishes them. */
function fakeSherpa() {
  const created: unknown[] = [];
  const generations: Generation[] = [];
  const sherpa = {
    GenerationConfig: class {
      constructor(options: Record<string, unknown>) {
        Object.assign(this, options);
      }
    },
    OfflineTts: {
      createAsync: vi.fn(async (config: unknown) => {
        created.push(config);
        return {
          sampleRate: 24000,
          numSpeakers: 1,
          generateAsync: (request: {
            text: string;
            generationConfig: Record<string, unknown>;
            onProgress: Generation["progress"];
          }) =>
            new Promise((resolve) => {
              generations.push({
                text: request.text,
                options: request.generationConfig,
                progress: request.onProgress,
                finish: () => resolve({ samples: new Float32Array(0), sampleRate: 24000 })
              });
            })
        };
      })
    }
  };
  return {
    sherpa: sherpa as unknown as SherpaModule,
    created,
    generations,
    createAsync: sherpa.OfflineTts.createAsync
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("createSpeechSynthesizer", () => {
  let root: string;
  beforeEach(() => {
    root = makeTempDirSync("mokun-speech-synth-");
    stageModels(root);
  });

  it("streams engine chunks to the caller and reports the totals", async () => {
    const fake = fakeSherpa();
    const synth = createSpeechSynthesizer({
      loadNative: async () => fake.sherpa,
      env: { MOKUN_SPEECH_MODELS: root },
      numThreads: 2
    });
    const chunks: SpeechAudioChunk[] = [];
    const pending = synth.synthesize(
      { text: "Guten Morgen.", lang: "de-DE", voiceId: "supertonic:M2" },
      (chunk) => chunks.push(chunk),
      new AbortController().signal
    );
    await flush();
    const [generation] = fake.generations;
    // The engine speaks at its own pace; the listener's pace is a playback rate on the frames.
    expect(generation?.options).toMatchObject({ sid: 6, speed: 1, extra: { lang: "de" } });
    expect(generation?.progress({ samples: new Float32Array([0.1, 0.2]), progress: 0.5 })).toBe(1);
    generation?.finish();
    await expect(pending).resolves.toEqual({
      status: "done",
      engine: "supertonic",
      sampleRate: 24000,
      samples: 2
    });
    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.samples[1]).toBeCloseTo(0.2);
    expect(fake.created[0]).toMatchObject({
      maxNumSentences: 1,
      model: {
        numThreads: 2,
        supertonic: { vocoder: path.join(root, "supertonic", "vocoder.int8.onnx") }
      }
    });
  });

  it("routes Chinese text to the Kokoro engine and creates each engine once", async () => {
    const fake = fakeSherpa();
    const synth = createSpeechSynthesizer({
      loadNative: async () => fake.sherpa,
      env: { MOKUN_SPEECH_MODELS: root }
    });
    const signal = new AbortController().signal;
    const first = synth.synthesize({ text: "今天天气很好。" }, () => {}, signal);
    await flush();
    fake.generations[0]?.finish();
    await expect(first).resolves.toMatchObject({ status: "done", engine: "kokoro-zh" });
    const second = synth.synthesize({ text: "再说一遍。" }, () => {}, signal);
    await flush();
    fake.generations[1]?.finish();
    await second;
    expect(fake.createAsync).toHaveBeenCalledTimes(1);
    expect(fake.generations[0]?.options).toMatchObject({ sid: 3 });
    expect(fake.created[0]).toMatchObject({
      model: { kokoro: { voices: path.join(root, "kokoro-zh", "voices.bin") } }
    });
  });

  it("prewarms an engine once without synthesizing, and the first request reuses it", async () => {
    const fake = fakeSherpa();
    const synth = createSpeechSynthesizer({
      loadNative: async () => fake.sherpa,
      env: { MOKUN_SPEECH_MODELS: root }
    });
    await synth.prewarm("kokoro-zh");
    await synth.prewarm("kokoro-zh");
    expect(fake.createAsync).toHaveBeenCalledTimes(1);
    expect(fake.generations).toHaveLength(0);
    const pending = synth.synthesize(
      { text: "今天天气很好。" },
      () => {},
      new AbortController().signal
    );
    await flush();
    fake.generations[0]?.finish();
    await pending;
    expect(fake.createAsync).toHaveBeenCalledTimes(1);
  });

  it("answers unavailable without touching native code when models are missing", async () => {
    const loadNative = vi.fn();
    const synth = createSpeechSynthesizer({
      loadNative,
      env: { MOKUN_SPEECH_MODELS: makeTempDirSync("mokun-speech-empty-") }
    });
    const outcome = await synth.synthesize(
      { text: "Hello there." },
      () => {},
      new AbortController().signal
    );
    expect(outcome).toMatchObject({ status: "unavailable", reason: "models_missing" });
    expect(loadNative).not.toHaveBeenCalled();
    expect(synth.availability().supertonic).toEqual({ available: false, modelDir: null });
  });

  it("reports an unloadable native module as unavailable", async () => {
    const synth = createSpeechSynthesizer({
      loadNative: async () => {
        throw new Error("dlopen failed");
      },
      env: { MOKUN_SPEECH_MODELS: root }
    });
    const outcome = await synth.synthesize(
      { text: "Hello there." },
      () => {},
      new AbortController().signal
    );
    expect(outcome).toMatchObject({
      status: "unavailable",
      reason: "native_unavailable",
      detail: "dlopen failed"
    });
  });

  it("runs requests of one engine one at a time", async () => {
    const fake = fakeSherpa();
    const synth = createSpeechSynthesizer({
      loadNative: async () => fake.sherpa,
      env: { MOKUN_SPEECH_MODELS: root }
    });
    const signal = new AbortController().signal;
    const a = synth.synthesize({ text: "First one." }, () => {}, signal);
    const b = synth.synthesize({ text: "Second one." }, () => {}, signal);
    await flush();
    expect(fake.generations.map((generation) => generation.text)).toEqual(["First one."]);
    fake.generations[0]?.finish();
    await a;
    await flush();
    expect(fake.generations.map((generation) => generation.text)).toEqual([
      "First one.",
      "Second one."
    ]);
    fake.generations[1]?.finish();
    await b;
  });

  it("cancels at once, drops late chunks and keeps the engine busy until it stops", async () => {
    const fake = fakeSherpa();
    const synth = createSpeechSynthesizer({
      loadNative: async () => fake.sherpa,
      env: { MOKUN_SPEECH_MODELS: root }
    });
    const controller = new AbortController();
    const chunks: SpeechAudioChunk[] = [];
    const a = synth.synthesize(
      { text: "A long sentence." },
      (chunk) => chunks.push(chunk),
      controller.signal
    );
    const b = synth.synthesize({ text: "Next sentence." }, () => {}, new AbortController().signal);
    await flush();
    controller.abort();
    await expect(a).resolves.toEqual({ status: "cancelled", engine: "supertonic" });
    expect(fake.generations[0]?.progress({ samples: new Float32Array(4), progress: 1 })).toBe(0);
    expect(chunks).toHaveLength(0);
    await flush();
    expect(fake.generations).toHaveLength(1);
    fake.generations[0]?.finish();
    await flush();
    expect(fake.generations).toHaveLength(2);
    fake.generations[1]?.finish();
    await expect(b).resolves.toMatchObject({ status: "done" });
  });

  it("returns cancelled for a request aborted before it starts", async () => {
    const fake = fakeSherpa();
    const synth = createSpeechSynthesizer({
      loadNative: async () => fake.sherpa,
      env: { MOKUN_SPEECH_MODELS: root }
    });
    const controller = new AbortController();
    controller.abort();
    await expect(
      synth.synthesize({ text: "Never spoken." }, () => {}, controller.signal)
    ).resolves.toMatchObject({ status: "cancelled" });
    expect(fake.generations).toHaveLength(0);
  });

  it("turns an engine failure into a failed outcome and retries creation next time", async () => {
    const fake = fakeSherpa();
    fake.createAsync.mockRejectedValueOnce(new Error("out of memory"));
    const synth = createSpeechSynthesizer({
      loadNative: async () => fake.sherpa,
      env: { MOKUN_SPEECH_MODELS: root }
    });
    const signal = new AbortController().signal;
    await expect(synth.synthesize({ text: "Try once." }, () => {}, signal)).resolves.toMatchObject({
      status: "unavailable",
      detail: "out of memory"
    });
    const retry = synth.synthesize({ text: "Try twice." }, () => {}, signal);
    await flush();
    fake.generations[0]?.finish();
    await expect(retry).resolves.toMatchObject({ status: "done" });
  });

  it("treats blank text as an empty success", async () => {
    const synth = createSpeechSynthesizer({
      loadNative: vi.fn(),
      env: { MOKUN_SPEECH_MODELS: root }
    });
    await expect(
      synth.synthesize({ text: "  \n" }, () => {}, new AbortController().signal)
    ).resolves.toMatchObject({
      status: "done",
      samples: 0
    });
  });
});
