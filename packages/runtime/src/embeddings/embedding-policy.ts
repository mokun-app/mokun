/**
 * Semantic-embedding lifecycle policy.
 *
 * One plane for "when / whether / which quantization" the on-device model runs:
 *  - Cold at idle — never warm from settings restore or UI connect.
 *  - Optional kill-switch (settings.semanticMemoryEnabled) so low-RAM / remote-LLM
 *    machines can stay on lexical FTS without loading ONNX at all.
 *  - Prefer q4 weights when present; fall back to q8 so existing app bundles keep working.
 *  - Which device runs it (WebGPU on Apple Silicon unless a model server shares
 *    this machine's GPU, CPU elsewhere), how many CPU threads and rows per call.
 */

import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { isLoopbackProviderUrl } from "../provider/provider-url-utils.js";

export type EmbeddingDtype = "q4" | "q8";
export type EmbeddingDevice = "webgpu" | "cpu";

/** Delay after first real semantic use before backfilling missing vectors. */
export const EMBEDDING_POST_USE_BACKFILL_DELAY_MS = 5_000;

/**
 * Liveness bound for one embedding-worker reply (`WorkerRpcClient`
 * `replyTimeoutMs`), the same bound as the reranker's: a worker whose model
 * load or batch never settles is terminated and the provider embeds in-process.
 * @provenance cap
 */
export const EMBEDDING_REPLY_TIMEOUT_MS = 2 * 60_000;
/**
 * How long the shared embedding host keeps the model after its last runtime
 * disconnected: a runtime the app relaunches (pool switch, about a second to
 * boot) reconnects to the loaded model instead of paying a new load.
 * @provenance design
 */
export const EMBEDDING_HOST_GRACE_MS = 60_000;

export const DEFAULT_EMBEDDING_DTYPE: EmbeddingDtype = "q4";

/**
 * Prior deadline of a per-submit embedding overlay (intent views, memory query
 * search) until its class has latency samples; past it the overlay falls back
 * to the lexical / structural answer.
 * @provenance prior
 */
export const EMBED_OVERLAY_DEADLINE_MS = 1_500;

const MODEL_NAME = "embeddinggemma-2";

/** True when on-device semantic embeddings should run (default on). */
export function isSemanticMemoryEnabled(flag: boolean | undefined): boolean {
  return flag !== false;
}

/**
 * Resolve quantization for the bundled (or cached) model.
 * Prefers `MOKUN_EMBEDDING_DTYPE` / q4, but falls back to q8 when only the
 * quantized (q8) artifact is staged — older app bundles ship q8 only.
 */
export function resolveEmbeddingDtype(modelParentDir?: string): EmbeddingDtype {
  const raw = process.env.MOKUN_EMBEDDING_DTYPE?.trim().toLowerCase();
  const preferred: EmbeddingDtype = raw === "q8" ? "q8" : DEFAULT_EMBEDDING_DTYPE;

  if (!modelParentDir) return preferred;

  const onnxDir = path.join(modelParentDir, MODEL_NAME, "onnx");
  const hasQ4 = existsSync(path.join(onnxDir, "model_q4.onnx"));
  const hasQ8 = existsSync(path.join(onnxDir, "model_quantized.onnx"));

  if (preferred === "q4") {
    if (hasQ4) return "q4";
    if (hasQ8) return "q8";
    return "q4"; // remote/dev fetch will pull q4
  }
  if (hasQ8) return "q8";
  if (hasQ4) return "q4";
  return "q8";
}

export interface EmbeddingDeviceInput {
  platform?: NodeJS.Platform;
  arch?: string;
  /** `MOKUN_EMBEDDING_DEVICE=cpu|webgpu`; wins over everything else. */
  override?: string | undefined;
  /** A model server this runtime talks to runs on this machine ({@link hasColocatedModelServer}). */
  colocatedModelServer?: boolean;
}

/**
 * WebGPU on Apple Silicon, CPU elsewhere and whenever a model server runs on
 * this machine; `MOKUN_EMBEDDING_DEVICE=cpu|webgpu` overrides. Measured
 * (M4 Pro, bundled EmbeddingGemma 2 q4, real 1.6k-char chunks at
 * {@link embeddingRowsPerCall} rows): CPU 4 threads 3.1 chunks/s, CPU 8
 * threads 5.1–5.3, WebGPU 13.6; WebGPU vectors match CPU at cosine ≥ 0.99999,
 * so stored vectors stay valid across devices. The
 * bundled darwin-arm64 ONNX Runtime carries the WebGPU provider; other
 * platforms ship different binaries and stay on CPU until measured there. A
 * WebGPU load that fails or returns an unhealthy probe vector falls back to CPU
 * (`createLocalExtractor`). ORT's CoreML provider is not an option (measured
 * with EmbeddingGemma-300m: 2.4 chunks/s, all-zero vectors, 15.5 GB RSS).
 *
 * Co-located model server → CPU. Apple Silicon has one unified-memory GPU
 * working set (~48 GB on 64 GB). Measured 2026-10-03 (M4 Pro 64 GB): a local
 * 35B Q8 server at 160k context allocated ~45.7 GB of Metal memory by itself;
 * EmbeddingGemma-300m on WebGPU added up to 3.4 GB. As the server's context grew, the
 * sum crossed the limit and its decode fell from ~35 to 0.01–0.4 tok/s for
 * 1–2 h, recovering the moment the Mokun process exited. A free-headroom
 * snapshot at load time would not have caught it — the server grew after the
 * embedding model loaded — so the rule keys on the server being local at all.
 * The cost, same machine, real chunks at {@link embeddingRowsPerCall} rows
 * (EmbeddingGemma 2): query embeds CPU 14.1 ms p50 vs WebGPU
 * 16.8 ms; bulk CPU 21.5 vs 62 chunks/s (avg 314 chars) and 5.3 vs 12.5
 * (avg 1.6k chars) — slower indexing, never slower retrieval.
 */
export function resolveEmbeddingDevice(input: EmbeddingDeviceInput = {}): EmbeddingDevice {
  const {
    platform = process.platform,
    arch = process.arch,
    override = process.env.MOKUN_EMBEDDING_DEVICE,
    colocatedModelServer = false
  } = input;
  const requested = override?.trim().toLowerCase();
  if (requested === "cpu" || requested === "webgpu") return requested;
  if (platform !== "darwin" || arch !== "arm64") return "cpu";
  return colocatedModelServer ? "cpu" : "webgpu";
}

/**
 * True when any endpoint this runtime sends model requests to is loopback —
 * the server shares this machine's GPU memory. LAN hosts (another machine's
 * LM Studio) do not count; a loopback proxy to a hosted API does, which costs
 * only the CPU/WebGPU difference above.
 */
export function hasColocatedModelServer(endpointUrls: Iterable<string | undefined>): boolean {
  for (const url of endpointUrls) {
    if (url && isLoopbackProviderUrl(url)) return true;
  }
  return false;
}

/**
 * Rows per model call. A query embed waits for at most one in-flight bulk
 * call (`EmbedLaneScheduler`), and the submit-time semantic search has a
 * 1.5 s deadline. Measured 2026-10-07 (M4 Pro, EmbeddingGemma 2 q4, real
 * chunks, avg 1.6k / 314 chars): CPU 16 rows 4.3 / 20.4 chunks/s at 3.9 s per
 * long call, 8 rows 4.7 / 21.0 at 1.7–1.9 s, 4 rows 5.3 / 21.5 at 0.76–0.85 s;
 * WebGPU 16 rows 12.2 / 60.6 at 1.4–1.5 s, 8 rows 12.5 / 62.1 at 0.64–0.74 s.
 * Smaller calls pad less, so they are no slower, and they keep a queued query
 * in budget.
 */
export function embeddingRowsPerCall(device: EmbeddingDevice): number {
  return device === "cpu" ? 4 : 8;
}

/**
 * Document chunks per second at those row counts, from the same measurement
 * (real chunks, 1.6k characters on average). A busy machine measured 30 %
 * below; the folder plan's estimate errs short by that much at worst.
 * @provenance measured
 */
export const DOCUMENT_CHUNKS_PER_SECOND: Readonly<Record<EmbeddingDevice, number>> = {
  cpu: 5.3,
  webgpu: 12.5
};

/**
 * CPU intra-op threads: leave two cores for the app and the GUI, never more
 * than 8 (4 → 8 measured +65 %, 12 no faster). On WebGPU most work leaves the
 * CPU; the setting still sizes the ops that stay there.
 */
export function embeddingIntraOpThreads(cores: number = os.cpus()?.length ?? 4): number {
  return Math.max(1, Math.min(8, cores - 2));
}

/** A usable embedding: finite, non-zero, unit length (the pipeline normalizes). */
export function isHealthyEmbedding(vector: readonly number[] | undefined): boolean {
  if (!vector || vector.length === 0) return false;
  let norm = 0;
  for (const value of vector) {
    if (!Number.isFinite(value)) return false;
    norm += value * value;
  }
  return Math.abs(Math.sqrt(norm) - 1) < 0.01;
}

export { MODEL_NAME as EMBEDDING_MODEL_NAME };
