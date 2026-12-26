/**
 * The connections of the engine host: who proved to be a client of this user,
 * what is sent to them, and how long the host stays after the last one left.
 */

import { randomBytes, timingSafeEqual } from "node:crypto";
import type net from "node:net";

import { encodeHostMessage, hostMessageReader } from "../platform/shared-host.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import type { EngineHome } from "./engine-home.js";
import type { EngineReply, EngineRequest, EngineState } from "./engine-types.js";

export interface HostClientsOptions {
  home: EngineHome;
  graceMs: number;
  log: (line: string) => void;
  /** What a client is told when it is welcomed. */
  greeting: () => EngineState;
  receive: (socket: net.Socket, request: EngineRequest) => void;
  /** A client's connection closed. */
  left: (socket: net.Socket) => void;
  /** Nobody was connected for the grace period. */
  expired: () => void;
}

export class HostClients {
  /** Every open connection; `clients` are those that proved themselves. */
  private readonly sockets = new Set<net.Socket>();
  private readonly clients = new Set<net.Socket>();
  private graceTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    server: net.Server,
    private readonly options: HostClientsOptions
  ) {
    server.on("connection", (socket) => this.accept(socket));
    this.armGrace();
  }

  private accept(socket: net.Socket): void {
    this.sockets.add(socket);
    const nonce = randomBytes(32).toString("hex");
    socket.on(
      "data",
      hostMessageReader(
        (message) => {
          const request = message as unknown as EngineRequest;
          if (this.clients.has(socket)) this.options.receive(socket, request);
          else if (request.type === "hello" && this.isProof(request.proof, nonce)) {
            this.welcome(socket);
          } else socket.destroy();
        },
        (line) => this.options.log(`unreadable message dropped (${line.length} chars)`)
      )
    );
    socket.resume();
    socket.on("error", (error) =>
      noteSuppressedError("engine-host-clients.socket", error, "best-effort")
    );
    socket.on("close", () => {
      this.sockets.delete(socket);
      if (!this.clients.delete(socket)) return;
      this.options.left(socket);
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
    this.stopGrace();
    this.clients.add(socket);
    this.reply(socket, { type: "state", state: this.options.greeting() });
  }

  tell(message: EngineReply): void {
    for (const socket of this.clients) this.reply(socket, message);
  }

  reply(socket: net.Socket, message: EngineReply): void {
    if (!socket.destroyed) socket.write(encodeHostMessage(message));
  }

  private armGrace(): void {
    this.stopGrace();
    this.graceTimer = setTimeout(() => this.options.expired(), this.options.graceMs);
  }

  stopGrace(): void {
    if (this.graceTimer) clearTimeout(this.graceTimer);
  }

  destroyAll(): void {
    for (const socket of this.sockets) socket.destroy();
  }
}
