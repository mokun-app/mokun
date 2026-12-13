/**
 * Shared EmbeddingGemma 2 model construction for the main thread (fallback)
 * and the embedding worker. Kept free of provider state so either side can load
 * ONNX without duplicating transformers.js setup. Owns the model's input
 * contract too (task prompts, input cap), so worker and fallback embed alike.
 */

import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { EmbeddingKind } from "./embedding-provider.js";
import {
  EMBEDDING_MODEL_NAME,
  embeddingIntraOpThreads,
  isHealthyEmbedding,
  resolveEmbeddingDevice,
  type EmbeddingDevice,
  type EmbeddingDtype
} from "./embedding-policy.js";
import { graphemeCutIndex } from "../utils/text-segmentation.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

/** A loaded model: unit-length sentence embeddings for already-prompted texts. */
export interface EmbeddingExtractor {
  embed(prompted: string[]): Promise<number[][]>;
  /** Releases the ORT sessions (GPU buffers included). */
  dispose(): Promise<void>;
}

const EMBEDDING_MODEL_REPO = "onnx-community/embeddinggemma-2-ONNX";
const MAX_INPUT_CHARS = 6_000; // @provenance cap
/**
 * Token cap per row. 6 000 characters stay below it; the model reads 8k, but
 * padding a batch to a longer row costs every row in it.
 * @provenance design
 */
const MAX_INPUT_TOKENS = 2_048;

/** EmbeddingGemma task prompts (the model's sentence-transformers `query` / `document`). */
export function applyEmbeddingPrompt(text: string, kind: EmbeddingKind): string {
  const squeezed = text.replace(/\s+/g, " ").trim();
  const clean = squeezed.slice(0, graphemeCutIndex(squeezed, MAX_INPUT_CHARS));
  return kind === "query"
    ? `task: search result | query: ${clean}`
    : `title: none | text: ${clean}`;
}

export function defaultEmbeddingCacheDir(): string {
  return process.env.MOKUN_EMBEDDING_CACHE_DIR ?? path.join(os.homedir(), ".mokun", "models");
}

/**
 * Locate the bundled model parent dir (contains `<modelName>/config.json`).
 * Prefers `MOKUN_EMBEDDING_MODEL_DIR`, then `MOKUN_RESOURCES/runtime/models`.
 */
export function resolveBundledModelParent(
  modelName: string = EMBEDDING_MODEL_NAME
): string | undefined {
  const explicit = process.env.MOKUN_EMBEDDING_MODEL_DIR?.trim();
  if (explicit) return explicit;

  const resources = process.env.MOKUN_RESOURCES?.trim();
  if (resources) {
    const candidate = path.join(resources, "runtime", "models");
    if (existsSync(path.join(candidate, modelName, "config.json"))) return candidate;
  }
  return undefined;
}

export interface LocalExtractor {
  extractor: EmbeddingExtractor;
  device: EmbeddingDevice;
}

const PROBE_TEXT = applyEmbeddingPrompt(
  "Mokun embedding probe — Rechnung 2025, invoice total.",
  "document"
);

export async function createLocalExtractor(options: {
  dtype: EmbeddingDtype;
  device?: EmbeddingDevice;
  intraOpNumThreads?: number;
}): Promise<LocalExtractor> {
  const device = options.device ?? resolveEmbeddingDevice();
  if (device === "webgpu") {
    try {
      const extractor = await loadExtractor("webgpu", options);
      const probe = (await extractor.embed([PROBE_TEXT]))[0];
      if (isHealthyEmbedding(probe)) return { extractor, device };
      console.error("[embeddings] WebGPU returned an unusable probe vector — using CPU");
      await extractor.dispose();
    } catch (error) {
      console.error(`[embeddings] WebGPU unavailable — using CPU: ${unknownErrorMessage(error)}`);
    }
  }
  return { extractor: await loadExtractor("cpu", options), device: "cpu" };
}

type EmbeddingTensor = { dims: number[]; data: Float32Array };

function unitRows(tensor: EmbeddingTensor): number[][] {
  const [rows = 0, width = 0] = tensor.dims;
  const out: number[][] = [];
  for (let row = 0; row < rows; row++) {
    const vector = Array.from(tensor.data.subarray(row * width, (row + 1) * width));
    const norm = Math.hypot(...vector);
    out.push(norm > 0 ? vector.map((value) => value / norm) : vector);
  }
  return out;
}

async function loadExtractor(
  device: EmbeddingDevice,
  options: { dtype: EmbeddingDtype; intraOpNumThreads?: number }
): Promise<EmbeddingExtractor> {
  const { env, AutoConfig, AutoModel, AutoTokenizer } = await import("@huggingface/transformers");

  const modelName = process.env.MOKUN_EMBEDDING_MODEL_NAME?.trim() || EMBEDDING_MODEL_NAME;
  const bundledDir = resolveBundledModelParent(modelName);
  let modelRef: string;
  if (bundledDir) {
    env.localModelPath = bundledDir;
    env.allowLocalModels = true;
    env.allowRemoteModels = false;
    modelRef = modelName;
  } else {
    env.allowRemoteModels = true;
    env.cacheDir = defaultEmbeddingCacheDir();
    modelRef = process.env.MOKUN_EMBEDDING_MODEL_REPO?.trim() || EMBEDDING_MODEL_REPO;
  }

  // EmbeddingGemma 2 is multimodal; transformers.js opens the vision / audio
  // encoders only when the config names them. Text only — the bundle ships
  // the text graph alone.
  const config = await AutoConfig.from_pretrained(modelRef);
  Reflect.deleteProperty(config, "vision_config");
  Reflect.deleteProperty(config, "audio_config");
  const tokenizer = await AutoTokenizer.from_pretrained(modelRef);
  const model = await AutoModel.from_pretrained(modelRef, {
    config,
    dtype: options.dtype,
    device,
    session_options: {
      intraOpNumThreads: options.intraOpNumThreads ?? embeddingIntraOpThreads(),
      interOpNumThreads: 1
    }
  });

  return {
    async embed(prompted) {
      if (prompted.length === 0) return [];
      const inputs = tokenizer(prompted, {
        padding: true,
        truncation: true,
        max_length: MAX_INPUT_TOKENS
      });
      const output = (await model(inputs)) as { sentence_embedding: EmbeddingTensor };
      return unitRows(output.sentence_embedding);
    },
    async dispose() {
      await model.dispose();
    }
  };
}
