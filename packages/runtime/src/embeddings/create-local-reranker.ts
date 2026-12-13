/**
 * Qwen3-Reranker construction for the reranker worker. Scores one passage per
 * forward pass: the export returns logits for every position, so batching
 * would multiply a ~150k-float-per-token buffer by the batch size.
 */

import { existsSync } from "node:fs";
import path from "node:path";
import { defaultEmbeddingCacheDir } from "./create-local-extractor.js";
import {
  RERANKER_DTYPE,
  RERANK_MAX_PROMPT_TOKENS,
  RERANKER_MODEL_NAME,
  RERANKER_MODEL_REPO,
  buildRerankPrompt,
  rerankerSessionOptions,
  yesProbability
} from "./reranker-policy.js";

export type RerankScorer = {
  score(query: string, documents: string[]): Promise<number[]>;
  dispose(): Promise<void>;
};

type LogitsTensor = { dims: number[]; data: Float32Array };

/** Bundled copy under `$MOKUN_RESOURCES/runtime/models/<name>`, if staged. */
export function resolveBundledRerankerParent(): string | undefined {
  const resources = process.env.MOKUN_RESOURCES?.trim();
  if (!resources) return undefined;
  const candidate = path.join(resources, "runtime", "models");
  return existsSync(path.join(candidate, RERANKER_MODEL_NAME, "config.json"))
    ? candidate
    : undefined;
}

export async function createLocalReranker(): Promise<RerankScorer> {
  const { env, AutoTokenizer, AutoModelForCausalLM } = await import("@huggingface/transformers");

  const bundledDir = resolveBundledRerankerParent();
  let modelRef: string;
  if (bundledDir) {
    env.localModelPath = bundledDir;
    env.allowLocalModels = true;
    env.allowRemoteModels = false;
    modelRef = RERANKER_MODEL_NAME;
  } else {
    env.allowRemoteModels = true;
    env.cacheDir = defaultEmbeddingCacheDir();
    modelRef = RERANKER_MODEL_REPO;
  }

  const tokenizer = await AutoTokenizer.from_pretrained(modelRef);
  const model = await AutoModelForCausalLM.from_pretrained(modelRef, {
    dtype: RERANKER_DTYPE,
    device: "cpu",
    session_options: rerankerSessionOptions()
  });

  const yesId = Number(tokenizer.convert_tokens_to_ids("yes"));
  const noId = Number(tokenizer.convert_tokens_to_ids("no"));

  return {
    async score(query, documents) {
      const scores: number[] = [];
      for (const document of documents) {
        const inputs = tokenizer(buildRerankPrompt(query, document), {
          truncation: true,
          max_length: RERANK_MAX_PROMPT_TOKENS
        });
        const output = (await model(inputs)) as { logits: LogitsTensor };
        const [, seqLen = 0, vocab = 0] = output.logits.dims;
        const offset = (seqLen - 1) * vocab;
        scores.push(
          yesProbability(
            output.logits.data[offset + yesId] ?? 0,
            output.logits.data[offset + noId] ?? 0
          )
        );
      }
      return scores;
    },
    async dispose() {
      await model.dispose();
    }
  };
}
