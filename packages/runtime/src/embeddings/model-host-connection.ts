/**
 * The runtime's end of the shared model host (`model-host.ts`): an `RpcWorker`
 * that `WorkerRpcClient` drives like its own thread (through its `spawn`
 * option). It connects to the host of this install and user, starts one when
 * none answers, and when no host can be reached it runs the model worker as a
 * thread of this runtime instead — the behavior before the host existed, so a
 * failed host never costs a search or an embed.
 *
 * `terminate` ends this runtime's connection, not the model: the host keeps it
 * for the other runtimes and exits after its last client left.
 */

import { EventEmitter } from "node:events";
import { existsSync, statSync } from "node:fs";
import type net from "node:net";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";

import {
  connectOrStartHost,
  encodeHostMessage,
  hostMessageReader,
  sharedHostAddress,
  type SharedHostAddress
} from "../platform/shared-host.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { workerEntryExists, type RpcWorker } from "./worker-rpc-client.js";

const HOST_ENTRY = new URL("./model-host.js", import.meta.url);

export interface ModelHostConnectionOptions {
  kind: "embeddings" | "reranker";
  /** The model worker entry the host (or the fallback thread) runs. */
  workerUrl: URL;
  /** How long the host outlives its last client. */
  graceMs: number;
  replyTimeoutMs: number;
  /** Test seam: the host entry; the built `model-host.js` beside this module by default. */
  hostUrl?: URL;
  /** Test seam: how long to wait for a started host. */
  listenDeadlineMs?: number;
}

type Link =
  | { kind: "pending"; queue: unknown[] }
  | { kind: "socket"; socket: net.Socket }
  | { kind: "thread"; thread: Worker }
  | { kind: "gone" };

class ModelHostWorker extends EventEmitter implements RpcWorker {
  private link: Link = { kind: "pending", queue: [] };
  private unrefed = false;

  constructor(
    private readonly options: ModelHostConnectionOptions,
    private readonly address: SharedHostAddress,
    private readonly hostPath: string
  ) {
    super();
    void this.connect();
  }

  postMessage(value: unknown): void {
    const link = this.link;
    if (link.kind === "pending") link.queue.push(value);
    else if (link.kind === "socket") link.socket.write(encodeHostMessage(value));
    else if (link.kind === "thread") link.thread.postMessage(value);
    else throw new Error(`${this.options.kind} model connection is closed`);
  }

  terminate(): Promise<number> {
    const link = this.link;
    this.link = { kind: "gone" };
    if (link.kind === "thread") return link.thread.terminate();
    if (link.kind === "socket") link.socket.destroy();
    else setImmediate(() => this.emit("exit", 0));
    return Promise.resolve(0);
  }

  unref(): void {
    this.unrefed = true;
    if (this.link.kind === "socket") this.link.socket.unref();
    if (this.link.kind === "thread") this.link.thread.unref();
  }

  private async connect(): Promise<void> {
    const socket = await connectOrStartHost(
      this.address.address,
      {
        entry: this.hostPath,
        args: [
          this.address.address,
          fileURLToPath(this.options.workerUrl),
          String(this.options.graceMs),
          String(this.options.replyTimeoutMs)
        ],
        logName: `model-host-${this.options.kind}.log`
      },
      {
        listenDeadlineMs: this.options.listenDeadlineMs,
        stillWanted: () => this.link.kind === "pending"
      }
    );
    if (this.link.kind !== "pending") {
      socket?.destroy();
      return;
    }
    if (socket) this.useSocket(socket, this.link.queue);
    else this.useThread(this.link.queue);
  }

  private useSocket(socket: net.Socket, queue: unknown[]): void {
    this.link = { kind: "socket", socket };
    if (this.unrefed) socket.unref();
    socket.on(
      "data",
      hostMessageReader(
        (message) => this.emit("message", message),
        (line) =>
          console.error(`[${this.options.kind}] unreadable host reply (${line.length} chars)`)
      )
    );
    socket.on("error", (error) => this.emit("error", error));
    socket.on("close", () => {
      if (this.link.kind === "socket" && this.link.socket === socket) this.link = { kind: "gone" };
      this.emit("exit", 0);
    });
    for (const message of queue) socket.write(encodeHostMessage(message));
  }

  private useThread(queue: unknown[]): void {
    console.error(
      `[${this.options.kind}] no shared model host — running the model in this runtime`
    );
    let thread: Worker;
    try {
      thread = new Worker(this.options.workerUrl);
    } catch (error) {
      this.link = { kind: "gone" };
      this.emit("error", new Error(unknownErrorMessage(error)));
      return;
    }
    this.link = { kind: "thread", thread };
    if (this.unrefed) thread.unref();
    thread.on("message", (message) => this.emit("message", message));
    thread.on("error", (error) => this.emit("error", error));
    thread.on("exit", (code) => this.emit("exit", code));
    for (const message of queue) thread.postMessage(message);
  }
}

/** The address the host for `options` listens at (this install, model worker and user). */
export function modelHostAddressFor(
  options: Pick<ModelHostConnectionOptions, "kind" | "workerUrl" | "hostUrl">
): SharedHostAddress {
  const hostPath = fileURLToPath(options.hostUrl ?? HOST_ENTRY);
  const workerPath = fileURLToPath(options.workerUrl);
  // The entries' write times: an updated install never joins the host of the build before it.
  const built = [hostPath, workerPath].map((file) =>
    existsSync(file) ? String(statSync(file).mtimeMs) : "missing"
  );
  return sharedHostAddress({
    kind: options.kind,
    identity: [hostPath, workerPath, ...built, process.execPath, os.homedir()]
  });
}

/**
 * The `spawn` for a model's `WorkerRpcClient`. Throws where the model worker is
 * not built (a source run), which makes the client run the model in-process as
 * before; without a built host it is the plain worker thread.
 */
export function connectModelHost(options: ModelHostConnectionOptions): RpcWorker {
  const hostUrl = options.hostUrl ?? HOST_ENTRY;
  if (!workerEntryExists(options.workerUrl)) {
    throw new Error(`${options.kind} worker entry not built in this runtime`);
  }
  if (!workerEntryExists(hostUrl)) return new Worker(options.workerUrl);
  return new ModelHostWorker(options, modelHostAddressFor(options), fileURLToPath(hostUrl));
}
