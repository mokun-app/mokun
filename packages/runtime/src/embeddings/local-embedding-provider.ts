/**
 * In-process embedding provider backed by EmbeddingGemma 2 (text graph) via
 * transformers.js (ONNX Runtime). Zero-config default: no server, no port, no
 * API key. Weights load lazily on first use.
 *
 * Inference runs in a dedicated worker thread so ORT session init cannot stall
 * the GUI Node event loop (Settings / Memory Overview). If the worker cannot
 * start, we fall back to in-process load.
 *
 * The device follows `resolveEmbeddingDevice`: the composition root supplies
 * the model endpoints it talks to (`setModelServerEndpoints`), and a model
 * loaded on WebGPU moves to CPU between batches once one of them is local.
 * It never moves back within a process — a local server can keep its GPU
 * memory after the chat switched to a hosted model.
 */

import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import { EmbedLaneScheduler, resolveEmbedLane } from "./embed-lane-scheduler.js";
import type { EmbedOptions, EmbeddingKind, EmbeddingProvider } from "./embedding-provider.js";
import {
  applyEmbeddingPrompt,
  createLocalExtractor,
  resolveBundledModelParent,
  type EmbeddingExtractor
} from "./create-local-extractor.js";
import { EmbeddingWorkerClient } from "./embedding-worker-client.js";
import {
  EMBEDDING_MODEL_NAME,
  embeddingRowsPerCall,
  hasColocatedModelServer,
  resolveEmbeddingDevice,
  resolveEmbeddingDtype,
  type EmbeddingDevice,
  type EmbeddingDtype
} from "./embedding-policy.js";

/** Stable cache key for stored vectors. Bump only if the model/dim changes. */
const MODEL_ID = EMBEDDING_MODEL_NAME;
const OUTPUT_DIMENSIONS = 768; // @provenance external EmbeddingGemma output width
/**
 * After a worker failure the provider embeds in-process this long before it
 * tries the worker again.
 * @provenance design
 */
const WORKER_RETRY_COOLDOWN_MS = 30_000;

export class LocalEmbeddingProvider implements EmbeddingProvider {
  readonly id = MODEL_ID;
  readonly dimensions = OUTPUT_DIMENSIONS;

  private extractorPromise: Promise<EmbeddingExtractor> | null = null;
  private ready = false;
  private dtype: EmbeddingDtype | null = null;
  private readonly scheduler = new EmbedLaneScheduler();
  private readonly worker = new EmbeddingWorkerClient();
  private useWorker: boolean | null = null;
  private workerRetryAt = 0;
  /** Device asked for at load (WebGPU may fall back); null until loaded. */
  private requestedDevice: EmbeddingDevice | null = null;
  /** Device the loaded model actually runs on. */
  private loadedDevice: EmbeddingDevice = "cpu";
  private modelServerEndpoints: () => Iterable<string | undefined> = () => [];
  private backendLoad: Promise<boolean> | null = null;

  /** The device the model runs on, or would load on now (env override, platform, co-located model server). */
  preferredDevice(): EmbeddingDevice {
    return this.requestedDevice ?? this.devicePreference();
  }

  /** Endpoints of the model servers this runtime sends requests to, read at each embed. */
  setModelServerEndpoints(endpoints: () => Iterable<string | undefined>): void {
    this.modelServerEndpoints = endpoints;
  }

  isReady(): boolean {
    return this.ready;
  }

  /** Resolved quantization for this process (q4 preferred, q8 fallback). */
  resolvedDtype(): EmbeddingDtype {
    if (!this.dtype) {
      this.dtype = resolveEmbeddingDtype(resolveBundledModelParent());
    }
    return this.dtype;
  }

  async warmup(): Promise<void> {
    await this.ensureBackend();
  }

  async embed(
    texts: string[],
    kind: EmbeddingKind = "document",
    options?: EmbedOptions
  ): Promise<number[][]> {
    if (texts.length === 0) return [];
    const dtype = this.resolvedDtype();
    await this.ensureBackend();
    const lane = resolveEmbedLane(kind, options?.lane);
    const vectors: number[][] = [];

    for (let i = 0; i < texts.length;) {
      const { rows, consumed } = await this.scheduler.run(lane, async () => {
        // Inside the slot no batch is in flight, so a device move is safe here.
        await this.followDevicePreference();
        const batch = texts.slice(i, i + embeddingRowsPerCall(this.loadedDevice));
        if (this.useWorker) {
          const device = this.requestedDevice ?? this.devicePreference();
          const out = await this.worker
            .embed(batch, kind, dtype, device, lane)
            .catch((err: unknown) => {
              noteSuppressedError("local-embedding-provider.worker-embed", err, "best-effort");
              return null;
            });
          if (out?.length === batch.length) return { rows: out, consumed: batch.length };
          // Worker died, wedged or answered with the wrong row count — fall through to in-process for this batch.
          this.fallBackToInProcess();
        }
        const extractor = await this.getInProcessExtractor();
        const rows = await extractor.embed(batch.map((t) => applyEmbeddingPrompt(t, kind)));
        return { rows, consumed: batch.length };
      });
      for (const row of rows) vectors.push(row);
      i += consumed;
    }
    return vectors;
  }

  /** Device the policy wants now (env override, platform, co-located model server). */
  private devicePreference(): EmbeddingDevice {
    return resolveEmbeddingDevice({
      colocatedModelServer: hasColocatedModelServer(this.modelServerEndpoints())
    });
  }

  /** A model on WebGPU moves to CPU when a local model server needs the GPU memory. */
  private async followDevicePreference(): Promise<void> {
    if (this.requestedDevice !== "webgpu" || this.devicePreference() !== "cpu") return;
    console.error(
      "[embeddings] a model server runs on this machine — moving the embedding model to CPU"
    );
    await this.unload();
    await this.ensureBackend();
  }

  /** Release the worker and the in-process model (their ORT sessions included). */
  async dispose(): Promise<void> {
    await this.unload();
  }

  private async unload(): Promise<void> {
    await this.worker.dispose();
    this.ready = false;
    this.useWorker = null;
    this.requestedDevice = null;
    this.loadedDevice = "cpu";
    await this.releaseInProcess();
  }

  /** Drops the in-process model; the worker holds the only copy once it is back. */
  private async releaseInProcess(): Promise<void> {
    const inProcess = this.extractorPromise;
    this.extractorPromise = null;
    await inProcess
      ?.then((extractor) => extractor.dispose())
      .catch((err: unknown) => console.error("[embeddings] in-process model release failed:", err));
  }

  private fallBackToInProcess(): void {
    this.useWorker = false;
    this.workerRetryAt = Date.now() + WORKER_RETRY_COOLDOWN_MS;
  }

  /** Single-flight: an embed racing a device move must not start a second load. */
  private ensureBackend(): Promise<boolean> {
    this.backendLoad ??= this.loadBackend().finally(() => {
      this.backendLoad = null;
    });
    return this.backendLoad;
  }

  private async loadBackend(): Promise<boolean> {
    if (this.useWorker === true) return true;
    // The worker is retried once its cooldown passed, so one failed batch
    // does not leave ORT on the main loop for the rest of the process.
    if (this.useWorker === false && Date.now() >= this.workerRetryAt && this.worker.isAvailable()) {
      this.useWorker = null;
    }
    if (this.useWorker === false) {
      await this.getInProcessExtractor();
      return false;
    }
    // Prefer worker so ORT never blocks the GUI event loop.
    if (this.worker.isAvailable()) {
      try {
        const requested = this.devicePreference();
        const device = await this.worker.warmup(this.resolvedDtype(), requested);
        this.useWorker = true;
        await this.releaseInProcess();
        this.ready = true;
        this.requestedDevice = requested;
        this.loadedDevice = device ?? "cpu";
        console.error(
          `[embeddings] Semantic model ready in worker (dtype=${this.resolvedDtype()}, device=${device ?? "cpu"})`
        );
        return true;
      } catch (err) {
        console.error(
          "[embeddings] worker warmup failed — falling back to in-process:",
          unknownErrorMessage(err)
        );
      }
    }
    this.fallBackToInProcess();
    await this.getInProcessExtractor();
    return false;
  }

  private getInProcessExtractor(): Promise<EmbeddingExtractor> {
    if (!this.extractorPromise) {
      const dtype = this.resolvedDtype();
      const requested = this.devicePreference();
      const started = Date.now();
      console.error(`[embeddings] Loading model in-process (dtype=${dtype})…`);
      this.extractorPromise = createLocalExtractor({ dtype, device: requested })
        .then(({ extractor, device }) => {
          this.ready = true;
          this.requestedDevice = requested;
          this.loadedDevice = device;
          console.error(
            `[embeddings] In-process model ready in ${Date.now() - started}ms (device=${device})`
          );
          return extractor;
        })
        .catch((err) => {
          this.extractorPromise = null;
          throw err;
        });
    }
    return this.extractorPromise;
  }
}

let shared: LocalEmbeddingProvider | null = null;

/** Process-wide singleton — one model load shared across memory, knowledge, and rerank. */
export function getLocalEmbeddingProvider(): LocalEmbeddingProvider {
  if (!shared) shared = new LocalEmbeddingProvider();
  return shared;
}
