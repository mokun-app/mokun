declare module "ws" {
  import { EventEmitter } from "node:events";
  import { IncomingMessage } from "node:http";
  import type { Duplex } from "node:stream";

  export interface WebSocket extends EventEmitter {
    readyState: number;
    /** Bytes queued by `send` but not yet written to the socket. */
    readonly bufferedAmount: number;
    send(data: string | Buffer): void;
    close(code?: number, reason?: string): void;
    /** Ping frame; the peer answers with `pong`. */
    ping(): void;
    /** Destroy the socket without a closing handshake (half-open peer). */
    terminate(): void;
    on(event: "message", listener: (data: Buffer) => void): this;
    on(event: "close", listener: (code: number, reason: Buffer) => void): this;
    on(event: string, listener: (...args: any[]) => void): this;
    readonly OPEN: number;
  }

  export interface WebSocketServerOptions {
    server?: any;
    maxPayload?: number;
    port?: number;
    host?: string;
    /** No listener of its own: the caller routes `upgrade` requests to `handleUpgrade`. */
    noServer?: boolean;
    /** False hands over one message per tick instead of all a packet holds at once. */
    allowSynchronousEvents?: boolean;
  }

  export class WebSocketServer extends EventEmitter {
    constructor(options?: WebSocketServerOptions);
    on(event: "connection", listener: (ws: WebSocket, request: IncomingMessage) => void): this;
    on(event: string, listener: (...args: any[]) => void): this;
    /** Every open connection. */
    readonly clients: Set<WebSocket>;
    handleUpgrade(
      request: IncomingMessage,
      socket: Duplex,
      head: Buffer,
      callback: (ws: WebSocket, request: IncomingMessage) => void
    ): void;
    close(): void;
  }

  /** Client side. Only the runtime's tests connect out — the app never does. */
  export interface ClientOptions {
    rejectUnauthorized?: boolean;
    headers?: Record<string, string>;
    /** The `Origin` header of the handshake. */
    origin?: string;
  }

  export default class WebSocketClient extends EventEmitter {
    constructor(address: string, options?: ClientOptions);
    readyState: number;
    readonly OPEN: number;
    close(code?: number, reason?: string): void;
    send(data: string | Buffer): void;
    on(event: "open", listener: () => void): this;
    on(event: "close", listener: (code: number, reason: Buffer) => void): this;
    on(event: "error", listener: (error: Error) => void): this;
    on(event: string, listener: (...args: any[]) => void): this;
  }
}
