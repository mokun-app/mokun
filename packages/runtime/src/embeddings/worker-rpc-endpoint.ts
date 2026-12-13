/**
 * The inside of a worker that serves `WorkerRpcClient` calls: runs a handler
 * per call (with an abort signal that a `cancel` message fires), answers by id,
 * and talks back with events and reverse calls. The same endpoint runs behind a
 * `parentPort` and behind a loopback peer, so there is one reply
 * implementation for both.
 */

import { noteSuppressedError, toError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";
import {
  remoteRpcError,
  serializeRpcError,
  type RpcErrorInfo,
  type RpcEvent,
  type RpcPort,
  type RpcRequest
} from "./worker-rpc-wire.js";
import type { TransferListItem } from "node:worker_threads";

export type CallContext = { signal: AbortSignal };

export type CallHandler = (args: unknown, context: CallContext) => Promise<unknown>;

type ReverseCall = { resolve: (result: unknown) => void; reject: (error: Error) => void };

export class WorkerEndpoint {
  private readonly controllers = new Map<number, AbortController>();
  private readonly reverse = new Map<number, ReverseCall>();
  private handlers: Readonly<Record<string, CallHandler>> = {};
  private onNotify: (method: string, args: unknown) => void = () => undefined;
  private nextId = 1;

  constructor(private readonly port: RpcPort) {
    port.on("message", (message) => this.onMessage(message));
  }

  /** Starts answering calls; messages that arrived earlier on the port have not been read yet. */
  serve<Calls extends { [M in keyof Calls]: { args: unknown; result: unknown } }>(
    handlers: {
      [M in keyof Calls]: (
        args: Calls[M]["args"],
        context: CallContext
      ) => Promise<Calls[M]["result"]>;
    },
    onNotify?: (method: string, args: unknown) => void
  ): void {
    // The peer builds its requests from the same `Calls` map, so each handler gets the args it declares.
    this.handlers = handlers as Readonly<Record<string, CallHandler>>;
    if (onNotify) this.onNotify = onNotify;
  }

  /** A message to the owner with no request behind it. */
  emit(event: string, data: unknown): void {
    this.port.postMessage({ type: "event", event, data } satisfies RpcEvent);
  }

  /** A reverse call: the owner's `onRequest` answers. */
  call(method: string, args: unknown, transfer?: readonly TransferListItem[]): Promise<unknown> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.reverse.set(id, { resolve, reject });
      try {
        this.port.postMessage({ type: "request", id, method, args } satisfies RpcRequest, transfer);
      } catch (error) {
        this.reverse.delete(id);
        reject(toError(error));
      }
    });
  }

  private onMessage(message: unknown): void {
    if (!isRecord(message)) return;
    switch (message.type) {
      case "call":
        void this.run(Number(message.id), String(message.method), message.args);
        return;
      case "cancel":
        this.controllers.get(Number(message.id))?.abort();
        return;
      case "notify":
        this.onNotify(String(message.method), message.args);
        return;
      case "reply":
        this.settleReverse(message);
        return;
    }
  }

  private async run(id: number, method: string, args: unknown): Promise<void> {
    const controller = new AbortController();
    this.controllers.set(id, controller);
    try {
      const handler = this.handlers[method];
      if (!handler) throw new Error(`unknown method "${method}"`);
      const result = await handler(args, { signal: controller.signal });
      this.send({ type: "ok", id, result }, { type: "error", id });
    } catch (error) {
      this.send({ type: "error", id, ...serializeRpcError(error) });
    } finally {
      this.controllers.delete(id);
    }
  }

  /** `fallback` carries what to answer when the first message cannot be cloned. */
  private send(message: Record<string, unknown>, fallback?: Record<string, unknown>): void {
    try {
      this.port.postMessage(message);
    } catch (error) {
      if (!fallback) return noteSuppressedError("worker-rpc.send", error, "best-effort");
      this.send({ ...fallback, ...serializeRpcError(error) });
    }
  }

  private settleReverse(message: Record<string, unknown>): void {
    const call = this.reverse.get(Number(message.id));
    if (!call) return;
    this.reverse.delete(Number(message.id));
    if (typeof message.error === "string") {
      const info = isRecord(message.errorInfo) ? (message.errorInfo as RpcErrorInfo) : undefined;
      call.reject(remoteRpcError({ error: message.error, ...(info ? { errorInfo: info } : {}) }));
    } else {
      call.resolve(message.result);
    }
  }
}
