/**
 * On-device reranker policy: which model, how much of each search it may
 * rescore, and the Qwen3-Reranker yes/no scoring contract.
 *
 * Qwen3-Reranker-0.6B is a causal LM: the ONNX export computes the full
 * 151k-vocab head for every token, so cost grows with passage length.
 * Measured on an M4 Pro (q4, 6 intra-op threads, 2026-09-30):
 *   ~0.20 s per passage at 210 tokens, ~0.50 s at 360 tokens;
 *   2.7 GB RSS while loaded (1.9 GB after dispose in-process — hence the
 *   dedicated worker that is terminated when idle).
 * The caps below keep one rerank near 2–3 s.
 */

import os from "node:os";
import { latinEquivalentCutIndex } from "../utils/text-segmentation.js";

export const RERANKER_MODEL_NAME = "qwen3-reranker-0.6b";
export const RERANKER_MODEL_REPO = "onnx-community/Qwen3-Reranker-0.6B-ONNX";
export const RERANKER_DTYPE = "q4";

/** Only the head of the fused result list is rescored; the rest keeps its order. */
export const RERANK_MAX_CANDIDATES = 10; // @provenance design
/** ~250 tokens of passage text — chunks are ~450 tokens, the start carries the topic. */
export const RERANK_MAX_DOCUMENT_CHARS = 1_000; // @provenance design
/**
 * Query text kept in the prompt, so passage and answer tail stay inside {@link RERANK_MAX_PROMPT_TOKENS}.
 * @provenance cap
 */
export const RERANK_MAX_QUERY_CHARS = 500;
/**
 * Token cap per scored prompt. Truncation cuts the right end, so prompt parts
 * above must leave room for the answer tail the yes/no logits are read at.
 * @provenance cap
 */
export const RERANK_MAX_PROMPT_TOKENS = 1_024;
/** Terminate the worker after this long without a rerank to hand the RAM back. */
export const RERANKER_IDLE_UNLOAD_MS = 3 * 60_000; // @provenance design
/**
 * The shared reranker host exits this long after its last runtime left. A
 * runtime leaves only after `RERANKER_IDLE_UNLOAD_MS` without a rerank, so the
 * idle wait has already happened; the exit returns the memory a terminated
 * model thread keeps.
 * @provenance design
 */
export const RERANKER_HOST_GRACE_MS = 5_000;
/**
 * How long a search waits for the rerank before keeping the fused order,
 * until the rerank has latency samples (then the learned deadline applies).
 * Reranking is a precision layer, so it fails open: a warm rerank (~2–3 s,
 * above) fits with margin, and so does a cold one in the usual case — the
 * worker spawn + q4 model load add seconds (not measured). A miss returns the
 * fused order; the rerank keeps running and warms the worker for the next search.
 * @provenance prior
 */
export const RERANK_SEARCH_DEADLINE_MS = 10_000;
/**
 * Liveness bound for one worker reply (`WorkerRpcClient` `replyTimeoutMs`).
 * A worker that stays alive without answering (a model load that never
 * settles, seen outside the app bundle) is terminated after this, so the
 * serialized rerank queue and the idle unload cannot wait on it forever.
 * Generous on purpose: a source run's first call downloads the model.
 * @provenance cap
 */
export const RERANKER_REPLY_TIMEOUT_MS = 2 * 60_000;

const SYSTEM_PROMPT =
  "Judge whether the Document meets the requirements based on the Query and the Instruct provided. " +
  'Note that the answer can only be "yes" or "no".';
const INSTRUCTION = "Given a question, retrieve passages from the user's documents that answer it";

function capText(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.slice(0, latinEquivalentCutIndex(clean, max));
}

/** Prompt format from the model card (thinking block closed, answer token next). */
export function buildRerankPrompt(query: string, document: string): string {
  const doc = capText(document, RERANK_MAX_DOCUMENT_CHARS);
  const question = capText(query, RERANK_MAX_QUERY_CHARS);
  return (
    `<|im_start|>system\n${SYSTEM_PROMPT}<|im_end|>\n` +
    `<|im_start|>user\n<Instruct>: ${INSTRUCTION}\n\n<Query>: ${question}\n\n<Document>: ${doc}<|im_end|>\n` +
    `<|im_start|>assistant\n<think>\n\n</think>\n`
  );
}

/** softmax([yes, no])[0], computed stably. */
export function yesProbability(yesLogit: number, noLogit: number): number {
  const max = Math.max(yesLogit, noLogit);
  const yes = Math.exp(yesLogit - max);
  const no = Math.exp(noLogit - max);
  return yes / (yes + no);
}

export function rerankerIntraOpThreads(): number {
  const cores = os.cpus()?.length ?? 4;
  return Math.max(1, Math.min(6, Math.floor(cores / 2)));
}

/**
 * ORT session options for the reranker. Intra-op threads do not spin while
 * waiting: ORT 1.30 runs MatMulNBits 2× faster on one thread than 1.24.3 but
 * its pool scales poorly (1 → 6 threads 1.5× vs 4.1×), and spinning workers
 * compete with the ones doing the work. Measured 2026-10-07 (M4 Pro, q4,
 * 10 passages of 43–656 chars, warm median): spinning 2.07–2.15 s, no spinning
 * 1.93–1.94 s (ORT 1.24.3: 1.48 s). KleidiAI off, LUT GEMM, prepacking off,
 * dynamic block sizes and 4 / 8 threads were no faster.
 */
export function rerankerSessionOptions(): Record<string, unknown> {
  return {
    intraOpNumThreads: rerankerIntraOpThreads(),
    interOpNumThreads: 1,
    extra: { "session.intra_op.allow_spinning": "0" }
  };
}
