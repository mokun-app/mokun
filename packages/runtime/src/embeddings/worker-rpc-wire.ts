/**
 * Messages and errors both halves of a worker RPC share: `WorkerRpcClient`
 * (the thread that owns the worker) and `WorkerEndpoint` (the thread inside it).
 *
 * Owner → worker: `{ ...payload, id }` requests (a payload with `type: "call"`
 * is served by a `WorkerEndpoint`), `cancel` and `notify`. Worker → owner:
 * `ok` / `error` replies to those requests, `event` and `request` (a reverse
 * call the owner answers with a `reply`).
 */

import type { TransferListItem } from "node:worker_threads";

import { unknownErrorCode, unknownErrorMessage } from "../utils/unknown-error.js";

export type RpcErrorInfo = { name: string; message: string; code?: string };

export type RpcErrorFields = { error: string; errorInfo: RpcErrorInfo };

/** A remote failure rebuilt on the receiving thread: `name` and `code` are the remote error's. */
export class WorkerRemoteError extends Error {
  readonly code: string | undefined;

  constructor(message: string, info?: RpcErrorInfo) {
    super(message);
    this.name = info?.name ?? "Error";
    this.code = info?.code;
  }
}

/** What crosses the thread boundary for a thrown value: a message plus its name and code. */
export function serializeRpcError(error: unknown): RpcErrorFields {
  const message = unknownErrorMessage(error);
  const code = unknownErrorCode(error);
  const name = error instanceof Error ? error.name : "Error";
  return { error: message, errorInfo: { name, message, ...(code ? { code } : {}) } };
}

export function remoteRpcError(fields: { error: string; errorInfo?: RpcErrorInfo }): Error {
  return fields.errorInfo
    ? new WorkerRemoteError(fields.error, fields.errorInfo)
    : new Error(fields.error);
}

export type RpcCancel = { type: "cancel"; id: number };
/** Owner → worker, the answer to a worker's `RpcRequest`. */
export type RpcReply = {
  type: "reply";
  id: number;
  result?: unknown;
  error?: string;
  errorInfo?: RpcErrorInfo;
};

/** Worker → owner, a message with no request behind it. */
export type RpcEvent = { type: "event"; event: string; data: unknown };
/** Worker → owner, a reverse call. */
export type RpcRequest = { type: "request"; id: number; method: string; args: unknown };

/** The part of a `Worker` / `MessagePort` the RPC halves use, so a thread-less peer can stand in. */
export interface RpcPort {
  postMessage(message: unknown, transfer?: readonly TransferListItem[]): void;
  on(event: "message", listener: (message: unknown) => void): unknown;
}
