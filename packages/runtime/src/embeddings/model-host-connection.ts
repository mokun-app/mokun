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

import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, openSync, statSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";

import { hostSpawnCwd } from "../platform/host-spawn-cwd.js";
import { childSafeEnv } from "../platform/user-tool-env.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import {
  encodeModelHostMessage,
  modelHostAddress,
  modelHostMessageReader,
  type ModelHostKind
} from "./model-host-wire.js";
import { workerEntryExists, type RpcWorker } from "./worker-rpc-client.js";

const HOST_ENTRY = new URL("./model-host.js", import.meta.url);

/**
 * How long a client waits for a host it started to listen. A host is a plain
 * Node start plus one bundle (well under a second); past this the host is
 * broken and the thread takes over.
 * @provenance cap
 */
const HOST_LISTEN_DEADLINE_MS = 10_000;
/** Pause between connect attempts while a just-started host comes up.
 * @provenance design */
const CONNECT_RETRY_MS = 100;

export interface ModelHostConnectionOptions {
  kind: ModelHostKind;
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
    private readonly address: { address: string; dir?: string },
    private readonly hostPath: string
  ) {
    super();
    void this.connect();
  }

  postMessage(value: unknown): void {
    const link = this.link;
    if (link.kind === "pending") link.queue.push(value);
    else if (link.kind === "socket") link.socket.write(encodeModelHostMessage(value));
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
    let socket = await this.tryConnect();
    if (!socket) {
      this.startHost();
      const deadline = Date.now() + (this.options.listenDeadlineMs ?? HOST_LISTEN_DEADLINE_MS);
      while (!socket && Date.now() < deadline && this.link.kind === "pending") {
        await new Promise((resolve) => setTimeout(resolve, CONNECT_RETRY_MS));
        socket = await this.tryConnect();
      }
    }
    if (this.link.kind !== "pending") {
      socket?.destroy();
      return;
    }
    if (socket) this.useSocket(socket, this.link.queue);
    else this.useThread(this.link.queue);
  }

  private tryConnect(): Promise<net.Socket | null> {
    return new Promise((resolve) => {
      const socket = net.connect(this.address.address);
      socket.once("connect", () => {
        socket.removeAllListeners("error");
        resolve(socket);
      });
      socket.once("error", () => resolve(null));
    });
  }

  private startHost(): void {
    try {
      const logDir = process.env.MOKUN_LOG_DIR;
      let stderr: number | "ignore" = "ignore";
      if (logDir) {
        mkdirSync(logDir, { recursive: true });
        stderr = openSync(path.join(logDir, `model-host-${this.options.kind}.log`), "a");
      }
      const child = spawn(
        process.execPath,
        [
          this.hostPath,
          this.address.address,
          fileURLToPath(this.options.workerUrl),
          String(this.options.graceMs),
          String(this.options.replyTimeoutMs)
        ],
        {
          cwd: hostSpawnCwd(),
          detached: true,
          stdio: ["ignore", "ignore", stderr],
          windowsHide: true,
          // The runtime's own variables locate the bundle and the models; the login shell is not needed.
          env: childSafeEnv(process.env)
        }
      );
      child.on("error", (error) => noteSuppressedError("model-host.spawn", error, "best-effort"));
      child.unref();
    } catch (error) {
      noteSuppressedError("model-host.spawn", error, "best-effort");
    }
  }

  private useSocket(socket: net.Socket, queue: unknown[]): void {
    this.link = { kind: "socket", socket };
    if (this.unrefed) socket.unref();
    socket.on(
      "data",
      modelHostMessageReader(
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
    for (const message of queue) socket.write(encodeModelHostMessage(message));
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
): { address: string; dir?: string } {
  const hostPath = fileURLToPath(options.hostUrl ?? HOST_ENTRY);
  const workerPath = fileURLToPath(options.workerUrl);
  // The entries' write times: an updated install never joins the host of the build before it.
  const built = [hostPath, workerPath].map((file) =>
    existsSync(file) ? String(statSync(file).mtimeMs) : "missing"
  );
  return modelHostAddress({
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
