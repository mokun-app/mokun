/**
 * The shared model host: one process that runs a model worker (the unchanged
 * `embedding-worker.js` or `reranker-worker.js`) for every runtime of this user
 * and install, so N open projects hold the model once instead of N times.
 *
 * Runtimes connect over a local socket (`model-host-wire.ts`) and speak the
 * worker's own messages. The host renumbers each request, queues it on the
 * interactive or bulk lane (`EmbedLaneScheduler`: an interactive embed overtakes
 * an indexing backlog from another project at every batch), and answers on the
 * connection that asked. A client's `dispose` only ends its own interest: the
 * model is shared. The host exits a grace period after its last client left —
 * and an exiting process hands back all of its memory, the native ONNX memory a
 * terminated worker thread keeps included.
 *
 * Started by `model-host-connection.ts` as
 * `node model-host.js <address> <worker entry path> <grace ms> <reply timeout ms>`.
 */

import { existsSync, mkdirSync, unlinkSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";

import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import { EmbedLaneScheduler, type EmbedLane } from "./embed-lane-scheduler.js";
import { encodeModelHostMessage, modelHostMessageReader } from "./model-host-wire.js";

export interface ModelHostOptions {
  /** Socket path or Windows pipe name. */
  address: string;
  /** Directory the socket lives in, created private to this user. */
  dir?: string;
  /** The model worker every client shares. */
  workerEntry: URL;
  /** The host exits this long after its last client disconnected. */
  graceMs: number;
  /** A forwarded request unanswered this long restarts the model worker. */
  replyTimeoutMs: number;
  log?: (line: string) => void;
}

export interface RunningModelHost {
  /** Resolves once the host stopped (grace ran out or `close` was called). */
  closed: Promise<void>;
  close(): Promise<void>;
}

type Forwarded = {
  socket: net.Socket;
  clientId: unknown;
  settle: () => void;
  timer: ReturnType<typeof setTimeout>;
};

/** Embeds name their lane; everything else (warmup, a rerank) is a user waiting. */
function laneOf(message: Record<string, unknown>): EmbedLane {
  return message.lane === "bulk" ? "bulk" : "interactive";
}

class ModelHost {
  private readonly clients = new Set<net.Socket>();
  private readonly forwarded = new Map<number, Forwarded>();
  private readonly lanes = new EmbedLaneScheduler();
  private worker: Worker | null = null;
  private nextId = 1;
  private graceTimer: ReturnType<typeof setTimeout> | null = null;
  /** A model moved to CPU for a local model server never moves back, whichever runtime asks. */
  private cpuOnly = false;
  private stopped = false;
  private resolveClosed!: () => void;
  readonly closed = new Promise<void>((resolve) => (this.resolveClosed = resolve));

  constructor(
    private readonly server: net.Server,
    private readonly options: ModelHostOptions
  ) {
    server.on("connection", (socket) => this.accept(socket));
    this.armGrace();
  }

  private log(line: string): void {
    this.options.log?.(`[model-host] ${line}`);
  }

  private accept(socket: net.Socket): void {
    this.clearGrace();
    this.clients.add(socket);
    const read = modelHostMessageReader(
      (message) => this.receive(socket, message),
      (line) => this.log(`unreadable message dropped (${line.length} chars)`)
    );
    socket.on("data", read);
    socket.on("error", (error) => noteSuppressedError("model-host.socket", error, "best-effort"));
    socket.on("close", () => {
      this.clients.delete(socket);
      if (this.clients.size === 0) this.armGrace();
    });
  }

  private receive(socket: net.Socket, message: Record<string, unknown>): void {
    if (message.type === "cancel") return;
    if (message.type === "dispose") {
      this.reply(socket, { type: "ok", id: message.id });
      return;
    }
    if (message.device === "cpu") this.cpuOnly = true;
    const request =
      this.cpuOnly && message.device === "webgpu" ? { ...message, device: "cpu" } : message;
    void this.lanes.run(laneOf(message), () => this.forward(socket, request));
  }

  /** One request at a time reaches the worker, which serializes ONNX work anyway. */
  private forward(socket: net.Socket, message: Record<string, unknown>): Promise<void> {
    return new Promise<void>((settle) => {
      if (socket.destroyed) return settle();
      const id = this.nextId++;
      const timer = setTimeout(() => this.restartWedged(), this.options.replyTimeoutMs);
      timer.unref();
      this.forwarded.set(id, { socket, clientId: message.id, settle, timer });
      try {
        this.ensureWorker().postMessage({ ...message, id });
      } catch (error) {
        this.answerFailed(id, error);
      }
    });
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(this.options.workerEntry);
    worker.on("message", (reply: Record<string, unknown>) => this.answer(reply));
    worker.on("error", (error) => this.workerGone(worker, error));
    worker.on("exit", (code) =>
      this.workerGone(worker, new Error(`model worker exited (${code})`))
    );
    this.worker = worker;
    return worker;
  }

  private answer(reply: Record<string, unknown>): void {
    const id = typeof reply.id === "number" ? reply.id : -1;
    const entry = this.forwarded.get(id);
    if (!entry) return;
    this.forwarded.delete(id);
    clearTimeout(entry.timer);
    this.reply(entry.socket, { ...reply, id: entry.clientId });
    entry.settle();
  }

  private answerFailed(id: number, error: unknown): void {
    const entry = this.forwarded.get(id);
    if (!entry) return;
    this.answer({ type: "error", id, error: unknownErrorMessage(error) });
  }

  private workerGone(worker: Worker, error: unknown): void {
    if (this.worker !== worker) return;
    this.worker = null;
    this.log(`model worker stopped: ${unknownErrorMessage(error)}`);
    for (const id of [...this.forwarded.keys()]) this.answerFailed(id, error);
  }

  private restartWedged(): void {
    const worker = this.worker;
    if (!worker) return;
    this.log(`no reply within ${this.options.replyTimeoutMs}ms — restarting the model worker`);
    this.workerGone(worker, new Error("model worker sent no reply in time — restarted"));
    worker
      .terminate()
      .catch((error: unknown) => noteSuppressedError("model-host.terminate", error, "best-effort"));
  }

  private reply(socket: net.Socket, message: unknown): void {
    if (socket.destroyed) return;
    socket.write(encodeModelHostMessage(message));
  }

  private armGrace(): void {
    this.clearGrace();
    this.graceTimer = setTimeout(() => void this.close(), this.options.graceMs);
  }

  private clearGrace(): void {
    if (this.graceTimer) clearTimeout(this.graceTimer);
    this.graceTimer = null;
  }

  async close(): Promise<void> {
    if (this.stopped) return this.closed;
    this.stopped = true;
    this.clearGrace();
    for (const socket of this.clients) socket.destroy();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
    const worker = this.worker;
    this.worker = null;
    await worker?.terminate();
    this.log("stopped");
    this.resolveClosed();
  }
}

/** A socket file whose host died stays behind; only a live host answers a connect. */
function liveHostAt(address: string): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = net.connect(address);
    probe.once("connect", () => {
      probe.destroy();
      resolve(true);
    });
    probe.once("error", () => resolve(false));
  });
}

function listen(server: net.Server, address: string): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(address, () => {
      server.off("error", reject);
      resolve();
    });
  });
}

/**
 * Listens at `address` and serves until the grace after the last client ran
 * out. Null when another live host already listens there (two runtimes raced
 * to start one).
 */
export async function startModelHost(options: ModelHostOptions): Promise<RunningModelHost | null> {
  if (options.dir) mkdirSync(options.dir, { recursive: true, mode: 0o700 });
  const server = net.createServer();
  try {
    await listen(server, options.address);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "EADDRINUSE" || (await liveHostAt(options.address))) return null;
    if (existsSync(options.address)) unlinkSync(options.address);
    await listen(server, options.address);
  }
  const host = new ModelHost(server, options);
  options.log?.(`[model-host] serving ${options.address}`);
  return { closed: host.closed, close: () => host.close() };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [address, workerPath, grace, timeout] = process.argv.slice(2);
  const log = (line: string) => process.stderr.write(`${new Date().toISOString()} ${line}\n`);
  const host = await startModelHost({
    address: address!,
    ...(process.platform === "win32" ? {} : { dir: path.dirname(address!) }),
    workerEntry: pathToFileURL(workerPath!),
    graceMs: Number(grace),
    replyTimeoutMs: Number(timeout),
    log
  }).catch((error: unknown) => {
    log(`[model-host] could not listen: ${unknownErrorMessage(error)}`);
    return null;
  });
  await host?.closed;
  process.exit(0);
}
