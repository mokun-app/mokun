/**
 * The one process that runs Mokun's chat engine for every runtime of this user.
 * A chat model takes most of a machine's memory, so there is one engine with
 * one model: runtimes ask for a model before each request (`acquire`) and give
 * it back after (`release`); two projects that ask for the same one share it.
 *
 * A request for another model waits while the loaded one works, and then until
 * it was idle for as long as loading it again takes. An agent's next step comes
 * within that time, so two chats never throw each other's model out between
 * steps, and nobody waits longer than the reload would have cost. With no turn
 * open anywhere there is nothing to wait for.
 *
 * The engine ends when it was idle for the `idleMs` last asked for, and with this
 * process, which ends a grace period after its last runtime left.
 *
 * It starts the program a runtime names, so it hears only those that prove they
 * can read the engine's key. A sandboxed command can reach the socket, not the key.
 *
 * Started by `engine-client.ts` as
 * `node engine-host.js <address> <engine home> <grace ms>`.
 */

import { randomBytes, timingSafeEqual } from "node:crypto";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { countOpenEndpointSubmits } from "../provider/kv-slot-endpoint-presence.js";
import {
  encodeHostMessage,
  hostMessageReader,
  listenAsOnlyHost,
  type SharedHostAddress
} from "../platform/shared-host.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import { EngineHome } from "./engine-home.js";
import { HubAccount, hubSignInFile, withHubAccess } from "./hub-account.js";
import type { HubFetch } from "./hub-library.js";
import { availableMiB } from "./memory-measure.js";
import { ModelDownloads, type DownloadState } from "./model-downloads.js";
import { EngineProcess, endLeftoverEngine, idleTime } from "./engine-process.js";
import type {
  EngineFailure,
  EngineLaunch,
  EngineReply,
  EngineRequest,
  EngineState
} from "./engine-types.js";

export interface EngineHostOptions extends SharedHostAddress {
  home: EngineHome;
  /** The host exits this long after its last client disconnected. */
  graceMs: number;
  /** `ModelDownloadsOptions.signedInFetch`. */
  signedInFetch?: HubFetch;
  /** Test seam: the memory other programs leave. */
  availableMiB?: () => number;
  log?: (line: string) => void;
}

export interface RunningEngineHost {
  /** Resolves once the host and its engine stopped. */
  closed: Promise<void>;
  close(): Promise<void>;
}

interface Lease {
  socket: net.Socket;
  id: number;
  launch: EngineLaunch;
  chat: string | undefined;
}

interface LoadedEngine {
  process: EngineProcess;
  leases: Set<Lease>;
  idleSince: number;
  idleMs: number;
  /** How long this load took: what throwing it out would cost. */
  loadMs: number;
  /** The chat whose conversation the engine holds and may leave on disk. */
  keep?: string | undefined;
}

class EngineHost {
  /** Every open connection; `clients` are those that proved themselves. */
  private readonly sockets = new Set<net.Socket>();
  private readonly clients = new Set<net.Socket>();
  private readonly waiting: Lease[] = [];
  private loaded: LoadedEngine | null = null;
  private state: EngineState = { phase: "off" };
  /** Starting or stopping: whoever waits is looked at when it is over. */
  private changing = false;
  private unloadAsked = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private graceTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private starting: EngineProcess | null = null;
  /** One that was stopped while it loaded, because nobody waited for it any more. */
  private abandoned: EngineProcess | null = null;
  /** By folder: a change of folder does not end what goes to the one before. */
  private readonly downloads = new Map<string, ModelDownloads>();
  private resolveClosed!: () => void;
  readonly closed = new Promise<void>((resolve) => (this.resolveClosed = resolve));

  constructor(
    private readonly server: net.Server,
    private readonly options: EngineHostOptions
  ) {
    server.on("connection", (socket) => this.accept(socket));
    this.armGrace();
  }

  private log(line: string): void {
    this.options.log?.(`[engine-host] ${line}`);
  }

  private accept(socket: net.Socket): void {
    this.sockets.add(socket);
    const nonce = randomBytes(32).toString("hex");
    socket.on(
      "data",
      hostMessageReader(
        (message) => {
          const request = message as unknown as EngineRequest;
          if (this.clients.has(socket)) this.receive(socket, request);
          else if (request.type === "hello" && this.isProof(request.proof, nonce)) {
            this.welcome(socket);
          } else socket.destroy();
        },
        (line) => this.log(`unreadable message dropped (${line.length} chars)`)
      )
    );
    socket.resume();
    socket.on("error", (error) => noteSuppressedError("engine-host.socket", error, "best-effort"));
    socket.on("close", () => {
      this.sockets.delete(socket);
      if (!this.clients.delete(socket)) return;
      this.drop((lease) => lease.socket === socket);
      if (this.clients.size === 0) this.armGrace();
    });
    this.reply(socket, { type: "challenge", nonce });
  }

  private isProof(proof: unknown, nonce: string): boolean {
    const expected = Buffer.from(this.options.home.proof(nonce));
    const given = Buffer.from(String(proof));
    return given.length === expected.length && timingSafeEqual(given, expected);
  }

  private welcome(socket: net.Socket): void {
    if (this.graceTimer) clearTimeout(this.graceTimer);
    this.clients.add(socket);
    this.reply(socket, { type: "state", state: this.state });
  }

  private receive(socket: net.Socket, message: EngineRequest): void {
    if (message.type === "acquire") {
      this.unloadAsked = false;
      this.waiting.push({ socket, id: message.id, launch: message.launch, chat: message.chat });
      this.advance();
    } else if (message.type === "release") {
      this.drop((lease) => lease.socket === socket && lease.id === message.id);
    } else if (message.type === "keep-chat") {
      const { loaded } = this;
      if (loaded?.process.launch.key === message.key) loaded.keep = message.chat;
    } else if (message.type === "forget-chat") {
      if (this.loaded?.keep === message.chat) this.loaded.keep = undefined;
    } else if (message.type === "unload") {
      this.unloadAsked = true;
      this.advance();
    } else if (message.type === "downloads") {
      this.downloadsOf(message.dir);
      this.reply(socket, { type: "downloads", downloads: this.allDownloads() });
    } else if (message.type === "download") {
      const { dir, download } = message;
      (this.holderOf(download.id) ?? this.downloadsOf(dir)).start(download);
    } else if (message.type === "resume-download") {
      this.holderOf(message.id)?.resume(message.id);
    } else if (message.type === "pause-download") {
      this.holderOf(message.id)?.pause(message.id);
    } else if (message.type === "cancel-download") {
      this.holderOf(message.id)
        ?.cancel(message.id)
        .catch((error: unknown) => {
          noteSuppressedError("engine-host.cancel-download", error, "best-effort");
        });
    }
  }

  private downloadsOf(dir: string): ModelDownloads {
    let downloads = this.downloads.get(dir);
    if (!downloads) {
      const { signedInFetch } = this.options;
      const tell = () => this.tell({ type: "downloads", downloads: this.allDownloads() });
      downloads = new ModelDownloads(dir, tell, { signedInFetch });
      this.downloads.set(dir, downloads);
    }
    return downloads;
  }

  private holderOf(id: string): ModelDownloads | undefined {
    return [...this.downloads.values()].find((downloads) => downloads.has(id));
  }

  private allDownloads(): DownloadState[] {
    return [...this.downloads.values()].flatMap((downloads) => downloads.states());
  }

  /** Ends the matching leases and waits. */
  private drop(matches: (lease: Lease) => boolean): void {
    for (const lease of this.waiting.filter(matches)) {
      this.waiting.splice(this.waiting.indexOf(lease), 1);
    }
    if (this.loaded) {
      for (const lease of [...this.loaded.leases].filter(matches)) {
        this.loaded.leases.delete(lease);
        this.loaded.idleSince = Date.now();
      }
    }
    this.advance();
  }

  /** The one place that decides what happens next. */
  private advance(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.giveUpLoading();
    if (this.changing || this.stopped) return;
    const loaded = this.loaded;
    if (loaded) this.grantWaiting(loaded);
    const next = this.waiting[0];
    if (!loaded) {
      if (next) void this.change(() => this.load(next.launch));
      return;
    }
    if (loaded.leases.size > 0) {
      if (next) this.setState({ phase: "waiting", model: next.launch.model });
      return;
    }
    const wait = this.unloadAsked ? 0 : this.waitBeforeEnd(loaded, next);
    if (wait === null) return;
    if (wait <= 0) {
      void this.change(() => this.unload(loaded));
      return;
    }
    if (next) this.setState({ phase: "waiting", model: next.launch.model });
    this.timer = setTimeout(() => this.advance(), wait);
  }

  /** A load nobody waits for goes on, in case they ask again, until it is in the way. */
  private giveUpLoading(): void {
    const { starting } = this;
    if (!starting || starting === this.abandoned) return;
    if (this.waiting.some(({ launch }) => launch.key === starting.launch.key)) return;
    if (!this.unloadAsked && this.waiting.length === 0) return;
    this.abandoned = starting;
    void starting.stop();
  }

  private grantWaiting(loaded: LoadedEngine): void {
    for (const lease of [...this.waiting]) {
      if (lease.launch.key !== loaded.process.launch.key) continue;
      this.waiting.splice(this.waiting.indexOf(lease), 1);
      loaded.leases.add(lease);
      // A request of anything else takes its place in the engine.
      if (lease.chat !== loaded.keep) loaded.keep = undefined;
      loaded.idleMs = idleTime(lease.launch.idleMs, loaded.process.launch.idleMs);
      const { baseUrl, contextTokens } = loaded.process;
      this.reply(lease.socket, {
        type: "ready",
        id: lease.id,
        baseUrl,
        ...(contextTokens ? { contextTokens } : {})
      });
    }
    if (this.waiting.length === 0) {
      this.setState({ phase: "ready", model: loaded.process.launch.model });
    }
  }

  /** How long an idle engine still stays; null = until something happens. */
  private waitBeforeEnd(loaded: LoadedEngine, next: Lease | undefined): number | null {
    const idleFor = Date.now() - loaded.idleSince;
    if (!next) {
      const { idleMs } = loaded;
      return idleMs > 0 ? idleMs - idleFor : null;
    }
    const others = countOpenEndpointSubmits(loaded.process.baseUrl) - this.waiting.length;
    return others > 0 ? loaded.loadMs - idleFor : 0;
  }

  private async change(step: () => Promise<void>): Promise<void> {
    this.changing = true;
    try {
      await step();
    } catch (error) {
      this.failWaiting({ code: "unknown", detail: unknownErrorMessage(error) });
    } finally {
      this.changing = false;
    }
    this.advance();
  }

  private async load(launch: EngineLaunch): Promise<void> {
    // Asked here, where the model loaded before has already left.
    const littleMemory = (launch.needMiB ?? 0) > (this.options.availableMiB ?? availableMiB)();
    this.setState({
      phase: "loading",
      model: launch.model,
      ...(littleMemory ? { littleMemory } : {})
    });
    const startedAt = Date.now();
    const process = await EngineProcess.start(launch, this.options.home, (line) =>
      this.options.log?.(line)
    );
    this.starting = process;
    this.giveUpLoading();
    const failure = await process.loaded();
    this.starting = null;
    if (failure && this.abandoned === process) {
      this.unloadAsked = false;
      this.setState({ phase: "off" });
      return;
    }
    if (failure) {
      this.log(`${launch.model} did not start: ${failure.code}`);
      this.failWaiting(this.stopped ? { ...failure, code: "stopped" } : failure, launch.key);
      return;
    }
    const now = Date.now();
    this.loaded = {
      process,
      leases: new Set(),
      idleSince: now,
      idleMs: launch.idleMs,
      loadMs: now - startedAt
    };
    this.log(`${launch.model} loaded in ${now - startedAt} ms`);
    void process.exited.then(() => this.engineGone(process));
  }

  private async unload(loaded: LoadedEngine): Promise<void> {
    this.unloadAsked = false;
    this.setState({ phase: "stopping", model: loaded.process.launch.model });
    this.loaded = null;
    await loaded.process.stop(loaded.keep);
    this.setState({ phase: "off" });
  }

  /** The engine ended by itself; its running requests fail on their own connections. */
  private engineGone(process: EngineProcess): void {
    if (this.stopped || this.loaded?.process !== process) return;
    this.loaded = null;
    const failure = process.failure();
    this.log(`${process.launch.model} ended unexpectedly: ${failure.code}`);
    this.setState({ phase: "failed", model: process.launch.model, failure });
    this.advance();
  }

  /** Answers everyone who waits for `key` (or everyone) with the failure. */
  private failWaiting(failure: EngineFailure, key?: string): void {
    const failed = this.waiting.filter((lease) => key === undefined || lease.launch.key === key);
    for (const lease of failed) {
      this.waiting.splice(this.waiting.indexOf(lease), 1);
      this.reply(lease.socket, { type: "failed", id: lease.id, failure });
    }
    const model = failed[0]?.launch.model;
    this.setState({ phase: "failed", ...(model ? { model } : {}), failure });
  }

  private setState(state: EngineState): void {
    if (JSON.stringify(state) === JSON.stringify(this.state)) return;
    this.state = state;
    this.tell({ type: "state", state });
  }

  private tell(message: EngineReply): void {
    for (const socket of this.clients) this.reply(socket, message);
  }

  private reply(socket: net.Socket, message: EngineReply): void {
    if (!socket.destroyed) socket.write(encodeHostMessage(message));
  }

  private armGrace(): void {
    if (this.graceTimer) clearTimeout(this.graceTimer);
    this.graceTimer = setTimeout(() => void this.close(), this.options.graceMs);
  }

  async close(): Promise<void> {
    if (this.stopped) return this.closed;
    this.stopped = true;
    if (this.graceTimer) clearTimeout(this.graceTimer);
    if (this.timer) clearTimeout(this.timer);
    await Promise.all([
      this.starting?.stop(),
      this.loaded?.process.stop(this.loaded.keep),
      ...[...this.downloads.values()].map((downloads) => downloads.close())
    ]);
    for (const socket of this.sockets) socket.destroy();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
    this.log("stopped");
    this.resolveClosed();
  }
}

/** Serves until the grace after the last client ran out; null when another host already does. */
export async function startEngineHost(
  options: EngineHostOptions
): Promise<RunningEngineHost | null> {
  const server = net.createServer({ pauseOnConnect: true });
  const early: net.Socket[] = [];
  const hold = (socket: net.Socket) => early.push(socket);
  server.on("connection", hold);
  if (!(await listenAsOnlyHost(server, options))) return null;
  // Only the one host may look for a leftover engine: a second one would end the first one's.
  if (await endLeftoverEngine(options.home)) options.log?.("[engine-host] ended a leftover engine");
  server.off("connection", hold);
  const host = new EngineHost(server, options);
  for (const socket of early) server.emit("connection", socket);
  return { closed: host.closed, close: () => host.close() };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [address, home, grace] = process.argv.slice(2);
  const log = (line: string) => process.stderr.write(`${new Date().toISOString()} ${line}\n`);
  const host = await startEngineHost({
    address: address!,
    ...(process.platform === "win32" ? {} : { dir: path.dirname(address!) }),
    home: new EngineHome(home),
    graceMs: Number(grace),
    signedInFetch: withHubAccess(new HubAccount({ store: hubSignInFile() })),
    log
  }).catch((error: unknown) => {
    log(`[engine-host] could not listen: ${unknownErrorMessage(error)}`);
    return null;
  });
  for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const) {
    process.once(signal, () => void host?.close());
  }
  await host?.closed;
  process.exit(0);
}
