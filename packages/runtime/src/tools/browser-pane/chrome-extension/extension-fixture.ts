import WebSocket from "ws";

import { MOKUN_DEV_EXTENSION_ID } from "./extension-profiles.js";

type Message = Record<string, unknown>;

/**
 * A stand-in for the Mokun extension on the relay's extension endpoint: it
 * records every command the relay sends, answers them from `answers` (by
 * method), and sends events by hand.
 */
export class FakeExtension {
  readonly commands: Array<{ id: number; method: string; params: unknown[] }> = [];
  answers = new Map<string, (params: unknown[]) => unknown>();
  private socket!: WebSocket;
  closed: Promise<string>;
  private settleClosed!: (reason: string) => void;

  constructor() {
    this.closed = new Promise<string>((resolve) => {
      this.settleClosed = resolve;
    });
  }

  /** Opens the socket as an extension page of `origin` would; rejects when the relay refuses it. */
  async connect(endpoint: string, origin = `chrome-extension://${MOKUN_DEV_EXTENSION_ID}`) {
    this.socket = new WebSocket(endpoint, { origin });
    this.socket.on("message", (data: Buffer) =>
      this.onCommand(JSON.parse(data.toString()) as Message)
    );
    this.socket.on("close", (_code: number, reason: Buffer) =>
      this.settleClosed(reason.toString())
    );
    await new Promise<void>((resolve, reject) => {
      this.socket.on("open", () => resolve());
      this.socket.on("error", (error: Error) => reject(error));
    });
    return this;
  }

  /** The handshake of an extension with these tabs. */
  handshake(tabIds: number[]): void {
    for (const id of tabIds)
      this.event("chrome.tabs.onCreated", [
        { id, index: 0, windowId: 1, active: true, pinned: false }
      ]);
    this.event("extension.initialized", []);
  }

  /** Holds what is sent next until `release`, so it all leaves in one packet. */
  hold(): () => void {
    const socket = (this.socket as unknown as { _socket: { cork(): void; uncork(): void } })
      ._socket;
    socket.cork();
    return () => socket.uncork();
  }

  event(method: string, params: unknown): void {
    this.socket.send(JSON.stringify({ method, params }));
  }

  close(reason?: string): void {
    if (reason === undefined) this.socket.close();
    else this.socket.close(1000, reason);
  }

  private onCommand(message: Message): void {
    const id = message.id as number;
    const method = message.method as string;
    const params = (message.params ?? []) as unknown[];
    this.commands.push({ id, method, params });
    const answer = this.answers.get(method)?.(params);
    this.socket.send(JSON.stringify({ id, result: answer ?? null }));
  }
}

/** The CDP side: what Playwright's `connectOverCDP` would send and receive. */
export class FakePlaywright {
  readonly received: Message[] = [];
  private socket!: WebSocket;
  private waiters: Array<() => void> = [];
  private lastId = 0;

  async connect(endpoint: string) {
    this.socket = new WebSocket(endpoint);
    this.socket.on("message", (data: Buffer) => {
      this.received.push(JSON.parse(data.toString()) as Message);
      for (const wake of this.waiters.splice(0)) wake();
    });
    await new Promise<void>((resolve, reject) => {
      this.socket.on("open", () => resolve());
      this.socket.on("error", (error: Error) => reject(error));
    });
    return this;
  }

  async call(method: string, params?: unknown, sessionId?: string): Promise<Message> {
    const id = ++this.lastId;
    this.socket.send(JSON.stringify({ id, method, params, sessionId }));
    return this.until((message) => message.id === id);
  }

  /** The first received message that matches, waiting for it when it has not arrived. */
  async until(match: (message: Message) => boolean): Promise<Message> {
    for (;;) {
      const found = this.received.find(match);
      if (found) return found;
      await new Promise<void>((resolve) => this.waiters.push(resolve));
    }
  }

  eventsOf(method: string): Message[] {
    return this.received.filter((message) => message.method === method);
  }

  close(): void {
    this.socket.close();
  }
}

/** Connects `client` and resolves with how the relay refused it (never with an open socket). */
export function refusal(
  endpoint: string,
  options: { origin?: string; host?: string } = {}
): Promise<string> {
  return new Promise<string>((resolve) => {
    const socket = new WebSocket(endpoint, {
      ...(options.origin ? { origin: options.origin } : {}),
      ...(options.host ? { headers: { host: options.host } } : {})
    });
    socket.on("open", () => {
      socket.close();
      resolve("opened");
    });
    socket.on("error", (error: Error) => resolve(error.message));
  });
}
