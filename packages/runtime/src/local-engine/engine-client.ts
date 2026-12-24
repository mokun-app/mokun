/**
 * A runtime's end of the engine host (`engine-host.ts`): borrows a model for
 * one request, starts the host when none runs, and hears what the engine does.
 * The connection is also what keeps the engine alive: when the last runtime is
 * gone, however it ended, the host stops the engine. A host that was killed
 * leaves the engine running: the next one ends it, so it is started at once.
 */

import type net from "node:net";
import { fileURLToPath } from "node:url";

import {
  connectHost,
  connectOrStartHost,
  encodeHostMessage,
  hostMessageReader,
  sharedHostAddress,
  type SharedHostAddress
} from "../platform/shared-host.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import type { ModelDownload } from "./download-notes.js";
import type { DownloadState } from "./model-downloads.js";
import { EngineHome } from "./engine-home.js";
import { STOP_GRACE_MS } from "./engine-process.js";
import {
  EngineFailureError,
  type EngineLaunch,
  type EngineReply,
  type EngineRequest,
  type EngineState
} from "./engine-types.js";

const HOST_ENTRY = new URL("./engine-host.js", import.meta.url);

/** Part of the address: runtimes and a host that speak differently never meet.
 * @provenance contract */
const PROTOCOL_VERSION = 3;
/** Bridges an app restart without loading the model again.
 * @provenance design */
const HOST_GRACE_MS = 15_000;

export interface EngineLease {
  baseUrl: string;
  /** The conversation length the engine opened, when it says so. */
  contextTokens?: number;
  release(): void;
}

interface PendingLease {
  launch: EngineLaunch;
  resolve: (lease: EngineLease) => void;
  reject: (error: Error) => void;
}

export interface EngineClientOptions {
  home?: EngineHome;
  /** Test seams: the address and how the host there is reached. */
  address?: SharedHostAddress;
  connect?: () => Promise<net.Socket | null>;
}

/** Longer than the engine gets to save a chat and then to end by itself.
 * @provenance derived */
const UNLOAD_WAIT_MS = 2 * STOP_GRACE_MS + 5_000;

/** A chat keeps the model busy, so its files cannot go. */
export class ModelInUseError extends Error {
  readonly code = "in-use";

  constructor(model: string) {
    super(`${model} is in use`);
    this.name = "ModelInUseError";
  }
}

export class EngineClient {
  readonly home: EngineHome;
  private readonly connect: () => Promise<net.Socket | null>;
  /** Reaches a host that runs already. */
  private readonly find: () => Promise<net.Socket | null>;
  private socket: Promise<net.Socket | null> | null = null;
  private readonly pending = new Map<number, PendingLease>();
  private readonly listeners = new Set<(state: EngineState) => void>();
  private nextId = 1;
  private closed = false;
  private current: EngineState = { phase: "off" };
  private currentDownloads: DownloadState[] = [];
  private readonly downloadListeners = new Set<(downloads: readonly DownloadState[]) => void>();

  constructor(options: EngineClientOptions = {}) {
    this.home = options.home ?? new EngineHome();
    const { address } =
      options.address ??
      sharedHostAddress({
        kind: "engine",
        identity: [this.home.dir, String(PROTOCOL_VERSION)]
      });
    this.find = options.connect ?? (() => connectHost(address));
    this.connect =
      options.connect ??
      (() =>
        connectOrStartHost(address, {
          entry: fileURLToPath(HOST_ENTRY),
          args: [address, this.home.dir, String(HOST_GRACE_MS)],
          logName: "engine-host.log"
        }));
  }

  state(): EngineState {
    return this.current;
  }

  /** Called with every change of the engine's state. Returns unsubscribe. */
  onState(listener: (state: EngineState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Waits until the model is loaded and ours to use, for this chat; give it back with `release`. */
  async acquire(launch: EngineLaunch, signal?: AbortSignal, chat?: string): Promise<EngineLease> {
    signal?.throwIfAborted();
    const socket = await this.connected();
    signal?.throwIfAborted();
    const id = this.nextId++;
    const lease = new Promise<EngineLease>((resolve, reject) => {
      this.pending.set(id, { launch, resolve, reject });
    });
    socket.ref();
    const cancel = () => {
      const waiting = this.pending.get(id);
      if (!waiting) return;
      this.pending.delete(id);
      this.send(socket, { type: "release", id });
      waiting.reject(signal!.reason as Error);
    };
    signal?.addEventListener("abort", cancel, { once: true });
    this.send(socket, { type: "acquire", id, launch, ...(chat ? { chat } : {}) });
    try {
      return await lease;
    } finally {
      signal?.removeEventListener("abort", cancel);
      if (this.pending.size === 0) socket.unref();
    }
  }

  /** Joins the host another runtime started, if one runs: only it knows what is loaded. */
  async join(): Promise<net.Socket | null> {
    this.socket ??= this.open(this.find);
    return this.socket;
  }

  /** The engine started with `key` leaves this chat's conversation on disk when it stops. */
  async keepChat(key: string, chat: string): Promise<void> {
    const socket = await this.socket;
    if (socket) this.send(socket, { type: "keep-chat", key, chat });
  }

  async forgetChat(chat: string): Promise<void> {
    const socket = await this.join();
    if (socket) this.send(socket, { type: "forget-chat", chat });
  }

  /** Frees the engine's memory once no request runs. Does not start a host for it. */
  async unload(): Promise<void> {
    const socket = await this.join();
    if (socket) this.send(socket, { type: "unload" });
  }

  /** Unloads `model` and waits until its files are no longer in use; fails while a chat keeps it busy. */
  async unloaded(model: string, waitMs = UNLOAD_WAIT_MS): Promise<void> {
    await this.join();
    // While one model waits for another, the state names the one that waits.
    const isGone = ({ phase, model: named }: EngineState) =>
      phase === "off" || phase === "failed" || (phase !== "waiting" && named !== model);
    if (isGone(this.current)) return;
    await this.unload();
    await new Promise<void>((resolve, reject) => {
      const settle = (done: () => void) => {
        clearTimeout(timer);
        stopListening();
        done();
      };
      const stopListening = this.onState((state) => {
        if (isGone(state)) settle(resolve);
      });
      const timer = setTimeout(() => settle(() => reject(new ModelInUseError(model))), waitMs);
    });
  }

  /** Asks what is being downloaded into the folder; the answer and every change reach `onDownloads`. */
  async watchDownloads(dir: string): Promise<void> {
    this.send(await this.connected(), { type: "downloads", dir });
  }

  async startDownload(dir: string, download: ModelDownload): Promise<void> {
    this.send(await this.connected(), { type: "download", dir, download });
  }

  async resumeDownload(id: string): Promise<void> {
    this.send(await this.connected(), { type: "resume-download", id });
  }

  async pauseDownload(id: string): Promise<void> {
    this.send(await this.connected(), { type: "pause-download", id });
  }

  /** Ends it and deletes what arrived. */
  async cancelDownload(id: string): Promise<void> {
    this.send(await this.connected(), { type: "cancel-download", id });
  }

  /** Whether a host is there to report anything. */
  isConnected(): boolean {
    return this.socket !== null;
  }

  downloads(): readonly DownloadState[] {
    return this.currentDownloads;
  }

  onDownloads(listener: (downloads: readonly DownloadState[]) => void): () => void {
    this.downloadListeners.add(listener);
    return () => this.downloadListeners.delete(listener);
  }

  private setDownloads(downloads: DownloadState[]): void {
    this.currentDownloads = downloads;
    for (const listener of this.downloadListeners) listener(downloads);
  }

  /** Ends this runtime's connection; the engine stops when it was the last. */
  async close(): Promise<void> {
    this.closed = true;
    const socket = await this.socket;
    socket?.destroy();
  }

  private async connected(): Promise<net.Socket> {
    // A look for a running host may still be on its way and find none.
    const socket = (await this.socket) ?? (await (this.socket ??= this.open(this.connect)));
    if (!socket) throw new Error("The local engine's host process did not start");
    return socket;
  }

  private async open(reach: () => Promise<net.Socket | null>): Promise<net.Socket | null> {
    const socket = await reach();
    const host = socket && (await this.introduced(socket));
    if (!host) this.socket = null;
    return host;
  }

  /** The connection once the host said what it is doing; null when it ended before. */
  private introduced(socket: net.Socket): Promise<net.Socket | null> {
    return new Promise((resolve) => {
      socket.once("close", () => resolve(null));
      const stopListening = this.onState(() => {
        stopListening();
        resolve(socket);
      });
      this.listen(socket, (nonce) =>
        this.send(socket, { type: "hello", proof: this.home.proof(nonce) })
      );
    });
  }

  private listen(socket: net.Socket, onChallenge: (nonce: string) => void): void {
    // Only a request that waits for its model keeps the runtime from exiting.
    socket.unref();
    socket.on(
      "data",
      hostMessageReader(
        (message) => {
          const reply = message as unknown as EngineReply;
          if (reply.type === "challenge") onChallenge(reply.nonce);
          else this.receive(socket, reply);
        },
        (line) => console.error(`[engine] unreadable host reply (${line.length} chars)`)
      )
    );
    socket.on("error", (error) =>
      noteSuppressedError("engine-client.socket", error, "best-effort")
    );
    socket.on("close", () => {
      this.socket = null;
      for (const [id, waiting] of this.pending) {
        this.pending.delete(id);
        const failure = { code: "stopped", detail: "the engine host ended" } as const;
        waiting.reject(new EngineFailureError(failure, waiting.launch.model));
      }
      this.setState({ phase: "off" });
      this.setDownloads([]);
      if (!this.closed && this.home.recordedProcess()) void this.replaceHost();
    });
  }

  private async replaceHost(): Promise<void> {
    try {
      await this.connected();
    } catch (error) {
      noteSuppressedError("engine-client.replace-host", error, "best-effort");
    }
  }

  private receive(socket: net.Socket, message: Exclude<EngineReply, { type: "challenge" }>): void {
    if (message.type === "state") return this.setState(message.state);
    if (message.type === "downloads") return this.setDownloads(message.downloads);
    const waiting = this.pending.get(message.id);
    if (!waiting) return;
    this.pending.delete(message.id);
    if (message.type === "failed") {
      waiting.reject(new EngineFailureError(message.failure, waiting.launch.model));
      return;
    }
    let released = false;
    waiting.resolve({
      baseUrl: message.baseUrl,
      ...(message.contextTokens ? { contextTokens: message.contextTokens } : {}),
      release: () => {
        if (released) return;
        released = true;
        this.send(socket, { type: "release", id: message.id });
      }
    });
  }

  private send(socket: net.Socket, message: EngineRequest): void {
    if (!socket.destroyed) socket.write(encodeHostMessage(message));
  }

  private setState(state: EngineState): void {
    this.current = state;
    for (const listener of this.listeners) listener(state);
  }
}
