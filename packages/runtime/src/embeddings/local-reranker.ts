/**
 * Bundled on-device reranker. Loads on the first rerank, serializes calls,
 * and terminates its worker after `RERANKER_IDLE_UNLOAD_MS` without use.
 * Returns null instead of throwing: a failed rerank keeps the search order.
 *
 * Where no worker entry is built (a source run: tsx, vitest, the live eval)
 * the model scores in this process instead — like `LocalEmbeddingProvider` —
 * so those runs rank like the app. Only a missing entry chooses that path; a
 * worker that fails to start or answer keeps the search order, so a broken
 * bundle never moves the model into the GUI process.
 */

import type { RerankScorer } from "./create-local-reranker.js";
import { connectModelHost } from "./model-host-connection.js";
import {
  RERANKER_HOST_GRACE_MS,
  RERANKER_IDLE_UNLOAD_MS,
  RERANKER_REPLY_TIMEOUT_MS
} from "./reranker-policy.js";
import { WorkerRpcClient } from "./worker-rpc-client.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export interface Reranker {
  /** One relevance score per document (0–1), or null when unavailable. */
  rerank(query: string, documents: string[]): Promise<number[] | null>;
}

export interface LocalRerankerOptions {
  workerUrl?: URL;
  /** Loads the scorer in this process (only when the worker entry is not built). */
  loadInProcess?: () => Promise<RerankScorer>;
}

async function loadScorerInProcess(): Promise<RerankScorer> {
  const { createLocalReranker } = await import("./create-local-reranker.js");
  return createLocalReranker();
}

export class LocalReranker implements Reranker {
  private readonly rpc: WorkerRpcClient;
  private readonly loadInProcess: () => Promise<RerankScorer>;
  private inProcess: Promise<RerankScorer> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private loggedFailure = false;
  private loggedInProcess = false;

  constructor(options: LocalRerankerOptions = {}) {
    const workerUrl = options.workerUrl ?? new URL("./reranker-worker.js", import.meta.url);
    this.rpc = new WorkerRpcClient(workerUrl, "reranker", {
      replyTimeoutMs: RERANKER_REPLY_TIMEOUT_MS,
      // One model for every runtime of this user, in a process that exits when idle (`model-host.ts`).
      spawn: () =>
        connectModelHost({
          kind: "reranker",
          workerUrl,
          graceMs: RERANKER_HOST_GRACE_MS,
          replyTimeoutMs: RERANKER_REPLY_TIMEOUT_MS
        })
    });
    this.loadInProcess = options.loadInProcess ?? loadScorerInProcess;
  }

  rerank(query: string, documents: string[]): Promise<number[] | null> {
    if (documents.length === 0) return Promise.resolve([]);
    const run = this.queue.then(() => this.score(query, documents));
    this.queue = run.catch((error: unknown) => {
      noteSuppressedError("local-reranker.rerank", error, "probe");
      return undefined;
    });
    return run;
  }

  async dispose(): Promise<void> {
    this.clearIdleTimer();
    await this.queue;
    await this.unload();
  }

  private async score(query: string, documents: string[]): Promise<number[] | null> {
    this.clearIdleTimer();
    try {
      const worker = this.rpc.ensureWorker();
      const scores = worker
        ? (await this.rpc.call(worker, { type: "score", query, documents })).scores
        : await this.scoreInProcess(query, documents);
      return Array.isArray(scores) && scores.length === documents.length
        ? (scores as number[])
        : null;
    } catch (err) {
      if (!this.loggedFailure) {
        this.loggedFailure = true;
        console.error("[reranker] on-device rerank failed — keeping search order:", err);
      }
      return null;
    } finally {
      this.armIdleTimer();
    }
  }

  private async scoreInProcess(query: string, documents: string[]): Promise<number[]> {
    if (!this.loggedInProcess) {
      this.loggedInProcess = true;
      // reranker-policy.ts: ~2.7 GB while loaded, ~1.9 GB stay after dispose in-process.
      console.error(
        "[reranker] no worker in this runtime — scoring in-process (holds ~2 GB until exit)"
      );
    }
    this.inProcess ??= this.loadInProcess().catch((err: unknown) => {
      this.inProcess = null;
      throw err;
    });
    return (await this.inProcess).score(query, documents);
  }

  private async unload(): Promise<void> {
    await this.rpc.terminate({ type: "dispose" });
    const inProcess = this.inProcess;
    this.inProcess = null;
    await inProcess
      ?.then((scorer) => scorer.dispose())
      .catch((err: unknown) => console.error("[reranker] in-process model release failed:", err));
  }

  private armIdleTimer(): void {
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      // Through the queue, so an unload never overlaps a rerank in flight.
      this.queue = this.queue.then(() => this.unload());
    }, RERANKER_IDLE_UNLOAD_MS);
    this.idleTimer.unref?.();
  }

  private clearIdleTimer(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }
}

let shared: LocalReranker | null = null;

/** Process-wide singleton — one reranker model per runtime. */
export function getLocalReranker(): LocalReranker {
  if (!shared) shared = new LocalReranker();
  return shared;
}
