/**
 * Runs the knowledge index's store in a worker thread and keeps it running:
 * lazy spawn on the first call, a restart after a crash with backoff, and an
 * end to restarting once it keeps crashing. Transport only — what the messages
 * mean lives in `project-knowledge-protocol.ts`; the thread-less variant
 * (loopback) passes `spawn`.
 *
 * The database is the state, so a replacement worker just reopens it; calls in
 * flight when the worker died fail with `KnowledgeWorkerCrashedError`. After a
 * crash loop the index stays unavailable for the process: running the store
 * in-process instead would repeat whatever killed the worker inside the runtime.
 */

import { SHARE_ENV } from "node:worker_threads";

import {
  WorkerRpcClient,
  workerEntryExists,
  type RequestAnswer,
  type RpcWorker,
  type WorkerCallOptions
} from "../embeddings/worker-rpc-client.js";
import { logRuntimeEvent } from "../utils/runtime-log.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import {
  KnowledgeIndexClosedError,
  KnowledgeIndexUnavailableError,
  KnowledgeWorkerCrashedError
} from "./project-knowledge-errors.js";
import type {
  KnowledgeCallName,
  KnowledgeCalls,
  KnowledgeNotifications,
  KnowledgeWorkerInit
} from "./project-knowledge-protocol.js";

export const KNOWLEDGE_WORKER_ENTRY = new URL("./project-knowledge-worker.js", import.meta.url);

export function knowledgeWorkerAvailable(entry: URL = KNOWLEDGE_WORKER_ENTRY): boolean {
  return workerEntryExists(entry);
}

export interface RestartPolicy {
  /** First restart delay; doubles per crash in a row. */
  backoffBaseMs: number;
  backoffMaxMs: number;
  /** A worker that ran this long starts the backoff over. */
  stableAfterMs: number;
  /** This many crashes within `crashWindowMs` end the restarting. */
  maxCrashes: number;
  crashWindowMs: number;
  /** A call that arrives during a longer backoff fails at once instead of waiting. */
  waitBoundMs: number;
  /** `close` gets this long to flush before the thread is terminated. */
  closeGraceMs: number;
}

export const DEFAULT_RESTART_POLICY: RestartPolicy = {
  backoffBaseMs: 1_000,
  backoffMaxMs: 30_000,
  stableAfterMs: 60_000,
  maxCrashes: 5,
  crashWindowMs: 10 * 60_000,
  waitBoundMs: 5_000,
  closeGraceMs: 3_000
};

/** What the owner supplies: the init to spawn with, and the handlers for what the worker sends. */
export interface KnowledgeHostHooks {
  init(): KnowledgeWorkerInit;
  onEvent(event: string, data: unknown): void;
  onRequest(method: string, args: unknown): Promise<RequestAnswer>;
  /** The worker is gone: whatever the owner tracks for it is stale. */
  onDown(): void;
}

/** Calls and notifications to the thread that holds the store. */
export interface KnowledgeTransport {
  call<M extends KnowledgeCallName>(
    method: M,
    args: KnowledgeCalls[M]["args"],
    options?: WorkerCallOptions
  ): Promise<KnowledgeCalls[M]["result"]>;
  notify<N extends keyof KnowledgeNotifications>(method: N, args: KnowledgeNotifications[N]): void;
  close(): Promise<void>;
}

export interface KnowledgeWorkerHostOptions {
  entry?: URL;
  spawn?: () => RpcWorker;
  policy?: Partial<RestartPolicy>;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class KnowledgeWorkerHost implements KnowledgeTransport {
  private readonly rpc: WorkerRpcClient;
  private readonly policy: RestartPolicy;
  private closed = false;
  private crashes: number[] = [];
  private crashesInARow = 0;
  private startedAt = 0;
  private restartAt = 0;
  private unavailable: KnowledgeIndexUnavailableError | null = null;

  constructor(
    private readonly hooks: KnowledgeHostHooks,
    options: KnowledgeWorkerHostOptions = {}
  ) {
    this.policy = { ...DEFAULT_RESTART_POLICY, ...options.policy };
    this.rpc = new WorkerRpcClient(options.entry ?? KNOWLEDGE_WORKER_ENTRY, "project-knowledge", {
      worker: () => ({ workerData: hooks.init(), env: SHARE_ENV }),
      ...(options.spawn ? { spawn: options.spawn } : {}),
      unref: true,
      onEvent: (event) => hooks.onEvent(event.event, event.data),
      onRequest: (method, args) => hooks.onRequest(method, args),
      onExit: (_worker, cause) => this.workerGone(cause)
    });
  }

  /** The live thread, if one is running (diagnostics and tests). */
  get worker(): RpcWorker | null {
    return this.rpc.isRunning() ? this.rpc.ensureWorker() : null;
  }

  async call<M extends KnowledgeCallName>(
    method: M,
    args: KnowledgeCalls[M]["args"],
    options?: WorkerCallOptions
  ): Promise<KnowledgeCalls[M]["result"]> {
    const worker = await this.workerForCall();
    const reply = await this.rpc.call(worker, { type: "call", method, args }, options);
    return reply.result as KnowledgeCalls[M]["result"];
  }

  notify<N extends keyof KnowledgeNotifications>(method: N, args: KnowledgeNotifications[N]): void {
    // A worker that is not running starts from the owner's current init.
    const worker = this.worker;
    if (worker) this.rpc.post(worker, { type: "notify", method, args });
  }

  async close(): Promise<void> {
    if (this.closed) return;
    const worker = this.worker;
    if (worker) {
      await Promise.race([
        this.rpc.call(worker, { type: "call", method: "close", args: undefined }),
        sleep(this.policy.closeGraceMs)
      ]).catch((error: unknown) =>
        noteSuppressedError("project-knowledge-worker-host.close", error, "best-effort")
      );
    }
    this.closed = true;
    this.rpc.rejectPending(new KnowledgeIndexClosedError());
    await this.rpc.terminate();
  }

  private async workerForCall(): Promise<RpcWorker> {
    this.assertUsable();
    if (!this.rpc.isRunning()) {
      const wait = this.restartAt - Date.now();
      if (wait > this.policy.waitBoundMs) {
        throw new KnowledgeIndexUnavailableError(
          `the worker restarts in ${Math.round(wait / 1000)}s`
        );
      }
      if (wait > 0) await sleep(wait);
      this.assertUsable();
    }
    const wasRunning = this.rpc.isRunning();
    const worker = this.rpc.ensureWorker();
    if (!worker) throw new KnowledgeIndexUnavailableError("the worker could not be started");
    if (!wasRunning) {
      this.startedAt = Date.now();
      logRuntimeEvent("project-knowledge", "index worker start", {
        crashes: this.crashes.length
      });
    }
    return worker;
  }

  private assertUsable(): void {
    if (this.closed) throw new KnowledgeIndexClosedError();
    if (this.unavailable) throw this.unavailable;
  }

  /** The error a dead worker's in-flight calls fail with; also books the restart. */
  private workerGone(cause: Error): Error {
    if (this.closed) return new KnowledgeIndexClosedError();
    const now = Date.now();
    const { crashWindowMs, maxCrashes, backoffBaseMs, backoffMaxMs, stableAfterMs } = this.policy;
    this.crashes = [...this.crashes.filter((at) => now - at < crashWindowMs), now];
    this.crashesInARow = now - this.startedAt >= stableAfterMs ? 1 : this.crashesInARow + 1;
    const restartInMs = Math.min(backoffMaxMs, backoffBaseMs * 2 ** (this.crashesInARow - 1));
    this.restartAt = now + restartInMs;
    this.hooks.onDown();
    const reason = unknownErrorMessage(cause);
    if (this.crashes.length >= maxCrashes) {
      this.unavailable = new KnowledgeIndexUnavailableError(
        `the worker crashed ${this.crashes.length} times within ${Math.round(crashWindowMs / 60_000)} minutes (${reason})`
      );
      console.error(`[project-knowledge] ${this.unavailable.message}`);
      return this.unavailable;
    }
    console.error(
      `[project-knowledge] index worker crashed (${reason}); restarting in ${restartInMs}ms`
    );
    return new KnowledgeWorkerCrashedError(`The index worker stopped: ${reason}`, restartInMs, {
      cause
    });
  }
}
