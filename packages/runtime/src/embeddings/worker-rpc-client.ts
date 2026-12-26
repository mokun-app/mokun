/**
 * Request/response plumbing for the workers a runtime thread owns: the
 * on-device model workers (embeddings, reranker) and the project knowledge
 * index. Workers answer `{ type: "ok", id, ... }` or
 * `{ type: "error", id, error }`; the client matches replies by id.
 *
 * A worker can stay alive and never answer (a model load that hangs), which
 * `error`/`exit` never report. A client constructed with `replyTimeoutMs`
 * treats a call unanswered for that long as a wedged worker: every pending
 * call rejects with `WorkerReplyTimeoutError` and the worker is terminated, so
 * the next call starts a fresh one instead of queueing behind the hang.
 *
 * Beyond replies a worker may send `event`s (no request behind them) and
 * `request`s of its own (reverse calls the owner answers); the knowledge index
 * uses both. `onExit` lets the owner decide when a dead worker is replaced and
 * which error its in-flight calls fail with.
 */

import type { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Worker, type TransferListItem, type WorkerOptions } from "node:worker_threads";

import { noteSuppressedError, unknownErrorMessage, toError } from "../utils/unknown-error.js";
import {
  remoteRpcError,
  serializeRpcError,
  type RpcCancel,
  type RpcErrorInfo,
  type RpcEvent,
  type RpcReply,
  type RpcRequest
} from "./worker-rpc-wire.js";

export { WorkerRemoteError } from "./worker-rpc-wire.js";

/** False only for a file: entry that is not on disk; other URLs are left to `new Worker`. */
export function workerEntryExists(url: URL): boolean {
  return url.protocol !== "file:" || existsSync(fileURLToPath(url));
}

export type WorkerReply = { type: "ok"; id: number } & Record<string, unknown>;

type WorkerMessage =
  | WorkerReply
  | { type: "error"; id: number; error: string; errorInfo?: RpcErrorInfo }
  | RpcEvent
  | RpcRequest;

/** A `Worker`, or a thread-less stand-in that speaks the same messages (`spawn`). */
export interface RpcWorker extends EventEmitter {
  postMessage(value: unknown, transfer?: readonly TransferListItem[]): void;
  terminate(): Promise<unknown>;
  unref?(): void;
}

type Pending = {
  /** The worker the call went to: only its death or silence fails the call. */
  worker: RpcWorker;
  resolve: (reply: WorkerReply) => void;
  reject: (err: Error) => void;
  timer?: ReturnType<typeof setTimeout>;
  /** Detaches the call's abort listener. */
  release?: () => void;
};

export class WorkerReplyTimeoutError extends Error {
  constructor(label: string, timeoutMs: number) {
    super(`${label} worker sent no reply within ${timeoutMs}ms — terminated`);
    this.name = "WorkerReplyTimeoutError";
  }
}

/** The answer to a worker's reverse call; `transfer` moves buffers instead of copying them. */
export type RequestAnswer = { result: unknown; transfer?: readonly TransferListItem[] };

export type WorkerRpcClientOptions = {
  /** Liveness bound per call; omitted = wait until the worker replies, errors or exits. */
  replyTimeoutMs?: number;
  /** `workerData`, `env: SHARE_ENV`, limits — evaluated at every spawn when a function. */
  worker?: WorkerOptions | (() => WorkerOptions);
  /** Replaces `new Worker(url)`: a peer without a thread (the knowledge index's loopback). */
  spawn?: () => RpcWorker;
  /** The worker must not keep the process alive. */
  unref?: boolean;
  onEvent?: (event: RpcEvent, worker: RpcWorker) => void;
  /** Answers a reverse call; a throw becomes a typed error reply. */
  onRequest?: (method: string, args: unknown) => Promise<RequestAnswer>;
  /**
   * A worker errored or exited, once per worker. The returned error replaces
   * the one its pending calls reject with.
   */
  onExit?: (worker: RpcWorker, error: Error) => Error | void;
};

export interface WorkerCallOptions {
  transfer?: readonly TransferListItem[];
  /** An abort posts `{ type: "cancel", id }`; the call itself settles when the worker replies. */
  signal?: AbortSignal;
}

export class WorkerRpcClient {
  private worker: RpcWorker | null = null;
  private readonly pending = new Map<number, Pending>();
  private readonly exitReported = new WeakSet<RpcWorker>();
  private nextId = 1;
  private startFailed = false;

  constructor(
    private readonly workerUrl: URL,
    private readonly label: string,
    private readonly options: WorkerRpcClientOptions = {}
  ) {}

  /** Starts the worker on demand; null when this runtime cannot host one. */
  ensureWorker(): RpcWorker | null {
    if (this.startFailed) return null;
    if (this.worker) return this.worker;
    if (!this.options.spawn && !workerEntryExists(this.workerUrl)) {
      // A source run (tsx, vitest): the entry is only built into dist/, and a
      // worker does not inherit the parent's TypeScript loader. Callers run in-process.
      this.startFailed = true;
      console.error(`[${this.label}] worker entry not built in this runtime — running in-process`);
      return null;
    }
    try {
      const worker = this.options.spawn?.() ?? this.startThread();
      if (this.options.unref) worker.unref?.();
      worker.on("message", (msg: WorkerMessage) => this.onMessage(worker, msg));
      worker.on("error", (err) => this.failWorker(worker, toError(err)));
      worker.on("exit", (code) =>
        this.failWorker(worker, new Error(`${this.label} worker exited with code ${code}`))
      );
      this.worker = worker;
      return worker;
    } catch (err) {
      this.startFailed = true;
      console.error(`[${this.label}] worker unavailable:`, unknownErrorMessage(err));
      return null;
    }
  }

  private startThread(): Worker {
    const { worker } = this.options;
    return new Worker(this.workerUrl, typeof worker === "function" ? worker() : worker);
  }

  isRunning(): boolean {
    return this.worker !== null;
  }

  call(
    worker: RpcWorker,
    payload: Record<string, unknown>,
    options: WorkerCallOptions = {}
  ): Promise<WorkerReply> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const entry: Pending = { worker, resolve, reject };
      const timeoutMs = this.options.replyTimeoutMs;
      if (timeoutMs !== undefined) {
        entry.timer = setTimeout(() => this.onReplyTimeout(worker, timeoutMs), timeoutMs);
        entry.timer.unref?.();
      }
      this.pending.set(id, entry);
      try {
        worker.postMessage({ ...payload, id }, options.transfer);
      } catch (err) {
        this.settle(id);
        reject(toError(err));
        return;
      }
      if (options.signal) entry.release = this.cancelOnAbort(worker, id, options.signal);
    });
  }

  /** Fire-and-forget message; FIFO with calls, so it takes effect before any later call. */
  post(worker: RpcWorker, message: Record<string, unknown>): void {
    worker.postMessage(message);
  }

  /** Terminates the worker, which frees its native (ONNX) memory. */
  async terminate(finalMessage?: Record<string, unknown>): Promise<void> {
    const worker = this.worker;
    if (!worker) return;
    if (finalMessage) {
      await this.call(worker, finalMessage).catch((err: unknown) => {
        console.error(`[${this.label}] dispose before terminate failed:`, err);
      });
    }
    await worker.terminate();
    this.worker = null;
    this.rejectPending(new Error(`[${this.label}] worker terminated`));
  }

  /** Fails every call still waiting, whatever worker it went to. */
  rejectPending(err: Error): void {
    for (const id of [...this.pending.keys()]) this.settle(id)?.reject(err);
  }

  private cancelOnAbort(worker: RpcWorker, id: number, signal: AbortSignal): () => void {
    const cancel = () => {
      try {
        worker.postMessage({ type: "cancel", id } satisfies RpcCancel);
      } catch (error) {
        noteSuppressedError("worker-rpc-client.cancel", error, "best-effort");
      }
    };
    if (signal.aborted) {
      cancel();
      return () => undefined;
    }
    signal.addEventListener("abort", cancel, { once: true });
    return () => signal.removeEventListener("abort", cancel);
  }

  /** Forgets a call and returns it; every path that ends a call goes through here. */
  private settle(id: number): Pending | undefined {
    const entry = this.pending.get(id);
    if (!entry) return undefined;
    this.pending.delete(id);
    clearTimeout(entry.timer);
    entry.release?.();
    return entry;
  }

  private onMessage(worker: RpcWorker, msg: WorkerMessage): void {
    switch (msg.type) {
      case "ok":
      case "error": {
        const pending = this.settle(msg.id);
        if (!pending) return;
        if (msg.type === "error") pending.reject(remoteRpcError(msg));
        else pending.resolve(msg);
        return;
      }
      case "event":
        try {
          this.options.onEvent?.(msg, worker);
        } catch (error) {
          noteSuppressedError(`${this.label}.event`, error, "best-effort");
        }
        return;
      case "request":
        void this.answer(worker, msg);
        return;
    }
  }

  private async answer(worker: RpcWorker, request: RpcRequest): Promise<void> {
    const handler = this.options.onRequest;
    let transfer: RequestAnswer["transfer"];
    let reply: RpcReply;
    try {
      if (!handler) throw new Error(`${this.label} has no handler for "${request.method}"`);
      const answer = await handler(request.method, request.args);
      transfer = answer.transfer;
      reply = { type: "reply", id: request.id, result: answer.result };
    } catch (error) {
      reply = { type: "reply", id: request.id, ...serializeRpcError(error) };
    }
    try {
      worker.postMessage(reply, transfer);
    } catch (error) {
      // A result that cannot be cloned: the worker still gets an answer.
      try {
        worker.postMessage({ type: "reply", id: request.id, ...serializeRpcError(error) });
      } catch (second) {
        noteSuppressedError(`${this.label}.reply`, second, "best-effort");
      }
    }
  }

  private onReplyTimeout(worker: RpcWorker, timeoutMs: number): void {
    this.rejectCallsTo(worker, new WorkerReplyTimeoutError(this.label, timeoutMs));
    if (this.worker === worker) this.worker = null;
    console.error(`[${this.label}] worker sent no reply within ${timeoutMs}ms — terminating it`);
    worker.terminate().catch((err: unknown) => {
      console.error(`[${this.label}] terminating the unresponsive worker failed:`, err);
    });
  }

  /**
   * A worker errored or exited (any code: a clean exit cannot answer either).
   * Only its own calls fail; a late event from a replaced worker leaves the
   * current one alone.
   */
  private failWorker(worker: RpcWorker, err: Error): void {
    let reason = err;
    if (!this.exitReported.has(worker)) {
      this.exitReported.add(worker);
      reason = this.options.onExit?.(worker, err) ?? err;
    }
    this.rejectCallsTo(worker, reason);
    if (this.worker === worker) this.worker = null;
  }

  private rejectCallsTo(worker: RpcWorker, err: Error): void {
    for (const [id, p] of [...this.pending]) {
      if (p.worker === worker) this.settle(id)?.reject(err);
    }
  }
}
