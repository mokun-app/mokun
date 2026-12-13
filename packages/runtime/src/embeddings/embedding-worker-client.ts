/**
 * Main-thread RPC client for the embedding worker.
 *
 * Falls back to null when Worker construction fails (e.g. odd test runners);
 * LocalEmbeddingProvider then loads in-process.
 */

import type { EmbedLane } from "./embed-lane-scheduler.js";
import type { EmbeddingKind } from "./embedding-provider.js";
import type { EmbeddingDevice, EmbeddingDtype } from "./embedding-policy.js";
import { EMBEDDING_HOST_GRACE_MS, EMBEDDING_REPLY_TIMEOUT_MS } from "./embedding-policy.js";
import { connectModelHost } from "./model-host-connection.js";
import { WorkerRpcClient } from "./worker-rpc-client.js";

const WORKER_ENTRY = new URL("./embedding-worker.js", import.meta.url);

export class EmbeddingWorkerClient {
  private readonly rpc = new WorkerRpcClient(WORKER_ENTRY, "embeddings", {
    replyTimeoutMs: EMBEDDING_REPLY_TIMEOUT_MS,
    // One model for every runtime of this user (`model-host.ts`).
    spawn: () =>
      connectModelHost({
        kind: "embeddings",
        workerUrl: WORKER_ENTRY,
        graceMs: EMBEDDING_HOST_GRACE_MS,
        replyTimeoutMs: EMBEDDING_REPLY_TIMEOUT_MS
      })
  });

  /** Returns false when the worker could not be started. */
  isAvailable(): boolean {
    return this.rpc.ensureWorker() !== null;
  }

  /** Loads the model; resolves the device it runs on, null when no worker could start. */
  async warmup(dtype: EmbeddingDtype, device: EmbeddingDevice): Promise<EmbeddingDevice | null> {
    const worker = this.rpc.ensureWorker();
    if (!worker) return null;
    const reply = await this.rpc.call(worker, { type: "warmup", dtype, device });
    return reply.device === "webgpu" ? "webgpu" : "cpu";
  }

  /** Null when no worker could start or the reply carried no vectors. */
  async embed(
    texts: string[],
    kind: EmbeddingKind,
    dtype: EmbeddingDtype,
    device: EmbeddingDevice,
    lane: EmbedLane
  ): Promise<number[][] | null> {
    const worker = this.rpc.ensureWorker();
    if (!worker) return null;
    // `lane` orders this batch against other runtimes' batches in the shared host.
    const reply = await this.rpc.call(worker, { type: "embed", dtype, device, texts, kind, lane });
    return (reply.vectors as number[][] | undefined) ?? null;
  }

  async dispose(): Promise<void> {
    await this.rpc.terminate({ type: "dispose" });
  }
}
