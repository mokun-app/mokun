import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";
import {
  isCompleteSpeechModelDir,
  kokoroFiles,
  resolveSpeechModelDir,
  supertonicFiles,
  vadModelFile
} from "./speech-model-paths.js";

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

function stage(dir: string, files: string[]): void {
  mkdirSync(dir, { recursive: true });
  for (const file of files) writeFileSync(path.join(dir, file), "x");
}

describe("speech model paths", () => {
  it("returns null when nothing is installed", () => {
    const root = makeTempDirSync("mokun-speech-");
    expect(resolveSpeechModelDir("supertonic", { MOKUN_SPEECH_MODELS: root })).toBeNull();
  });

  it("finds a complete engine folder under the override root", () => {
    const root = makeTempDirSync("mokun-speech-");
    stage(path.join(root, "supertonic"), SUPERTONIC);
    stage(path.join(root, "kokoro-zh"), KOKORO);
    const env = { MOKUN_SPEECH_MODELS: root };
    expect(resolveSpeechModelDir("supertonic", env)).toBe(path.join(root, "supertonic"));
    expect(resolveSpeechModelDir("kokoro-zh", env)).toBe(path.join(root, "kokoro-zh"));
  });

  it("rejects a folder that lacks one required file", () => {
    const root = makeTempDirSync("mokun-speech-");
    stage(path.join(root, "supertonic"), SUPERTONIC.slice(1));
    expect(isCompleteSpeechModelDir("supertonic", path.join(root, "supertonic"))).toBe(false);
  });

  it("resolves below the bundle's runtime/models/speech", () => {
    const resources = makeTempDirSync("mokun-speech-");
    const dir = path.join(resources, "runtime", "models", "speech", "kokoro-zh");
    stage(dir, KOKORO);
    expect(resolveSpeechModelDir("kokoro-zh", { MOKUN_RESOURCES: resources })).toBe(dir);
  });

  it("accepts the unquantized Kokoro model and lists only the rule FSTs that exist", () => {
    const dir = makeTempDirSync("mokun-speech-");
    stage(dir, [...KOKORO.slice(1), "model.onnx", "number-zh.fst"]);
    expect(isCompleteSpeechModelDir("kokoro-zh", dir)).toBe(true);
    const files = kokoroFiles(dir);
    expect(files.model).toBe(path.join(dir, "model.onnx"));
    expect(files.ruleFsts).toBe(path.join(dir, "number-zh.fst"));
    expect(files.lexicon.split(",")).toHaveLength(2);
  });

  it("finds the voice-activity model of talk mode", () => {
    const root = makeTempDirSync("mokun-speech-");
    expect(resolveSpeechModelDir("vad", { MOKUN_SPEECH_MODELS: root })).toBeNull();
    stage(path.join(root, "vad"), ["silero_vad.onnx", "LICENSE"]);
    const dir = resolveSpeechModelDir("vad", { MOKUN_SPEECH_MODELS: root });
    expect(dir).toBe(path.join(root, "vad"));
    expect(vadModelFile(dir as string)).toBe(path.join(root, "vad", "silero_vad.onnx"));
  });

  it("names every Supertonic file", () => {
    const files = supertonicFiles("/models/st");
    expect(files.vocoder).toBe("/models/st/vocoder.int8.onnx");
    expect(Object.keys(files)).toHaveLength(7);
  });
});
