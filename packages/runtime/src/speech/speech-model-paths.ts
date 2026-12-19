/**
 * Where the speech models live and whether a directory is complete. The bundle
 * stages `runtime/models/speech/<engine>/` (like whisper and the OCR models);
 * `MOKUN_SPEECH_MODELS` points at a folder holding one subfolder per engine.
 * A missing model is a result (`null`), never a throw.
 */

import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { SpeechEngineId } from "./speech-types.js";

const SUPERTONIC_FILES = {
  durationPredictor: "duration_predictor.int8.onnx",
  textEncoder: "text_encoder.int8.onnx",
  vectorEstimator: "vector_estimator.int8.onnx",
  vocoder: "vocoder.int8.onnx",
  ttsJson: "tts.json",
  unicodeIndexer: "unicode_indexer.bin",
  voiceStyle: "voice.bin"
} as const;

const VAD_FILE = "silero_vad.onnx";
const KOKORO_MODEL_FILES = ["model.int8.onnx", "model.onnx"] as const;
const KOKORO_LEXICONS = ["lexicon-us-en.txt", "lexicon-zh.txt"] as const;
const KOKORO_RULE_FSTS = ["date-zh.fst", "number-zh.fst", "phone-zh.fst"] as const;

/** What `runtime/models/speech/<id>/` can hold: the two synthesis engines and the voice-activity model of talk mode. */
export type SpeechModelId = SpeechEngineId | "vad";

export interface SupertonicFiles {
  durationPredictor: string;
  textEncoder: string;
  vectorEstimator: string;
  vocoder: string;
  ttsJson: string;
  unicodeIndexer: string;
  voiceStyle: string;
}

export interface KokoroFiles {
  model: string;
  voices: string;
  tokens: string;
  /** Comma-joined, the form sherpa reads. */
  lexicon: string;
  /** Comma-joined; empty when the model folder ships none. */
  ruleFsts: string;
}

function repoRoot(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
}

function candidateRoots(env: NodeJS.ProcessEnv): string[] {
  const override = env.MOKUN_SPEECH_MODELS?.trim();
  if (override) return [override];
  const resources = env.MOKUN_RESOURCES?.trim();
  return [
    ...(resources ? [path.join(resources, "runtime", "models", "speech")] : []),
    path.join(repoRoot(), ".cache", "speech")
  ];
}

function allExist(dir: string, files: readonly string[]): boolean {
  return files.every((file) => existsSync(path.join(dir, file)));
}

function firstExisting(dir: string, files: readonly string[]): string | undefined {
  return files.find((file) => existsSync(path.join(dir, file)));
}

/** Whether `dir` holds everything `engine` needs to start. */
export function isCompleteSpeechModelDir(engine: SpeechModelId, dir: string): boolean {
  if (engine === "vad") return allExist(dir, [VAD_FILE]);
  if (engine === "supertonic") return allExist(dir, Object.values(SUPERTONIC_FILES));
  return (
    firstExisting(dir, KOKORO_MODEL_FILES) !== undefined &&
    allExist(dir, ["voices.bin", "tokens.txt", ...KOKORO_LEXICONS])
  );
}

/** The first complete model folder of `engine`, or `null` when none is installed. */
export function resolveSpeechModelDir(
  engine: SpeechModelId,
  env: NodeJS.ProcessEnv = process.env
): string | null {
  for (const root of candidateRoots(env)) {
    const dir = path.join(root, engine);
    if (isCompleteSpeechModelDir(engine, dir)) return dir;
  }
  return null;
}

/** The Silero VAD model inside its resolved folder. */
export function vadModelFile(dir: string): string {
  return path.join(dir, VAD_FILE);
}

export function supertonicFiles(dir: string): SupertonicFiles {
  const at = (file: string): string => path.join(dir, file);
  return {
    durationPredictor: at(SUPERTONIC_FILES.durationPredictor),
    textEncoder: at(SUPERTONIC_FILES.textEncoder),
    vectorEstimator: at(SUPERTONIC_FILES.vectorEstimator),
    vocoder: at(SUPERTONIC_FILES.vocoder),
    ttsJson: at(SUPERTONIC_FILES.ttsJson),
    unicodeIndexer: at(SUPERTONIC_FILES.unicodeIndexer),
    voiceStyle: at(SUPERTONIC_FILES.voiceStyle)
  };
}

export function kokoroFiles(dir: string): KokoroFiles {
  const model = firstExisting(dir, KOKORO_MODEL_FILES) ?? KOKORO_MODEL_FILES[0];
  return {
    model: path.join(dir, model),
    voices: path.join(dir, "voices.bin"),
    tokens: path.join(dir, "tokens.txt"),
    lexicon: KOKORO_LEXICONS.map((file) => path.join(dir, file)).join(","),
    ruleFsts: KOKORO_RULE_FSTS.filter((file) => existsSync(path.join(dir, file)))
      .map((file) => path.join(dir, file))
      .join(",")
  };
}
