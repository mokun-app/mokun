/**
 * A worker without a thread: the peer behind it runs on the caller's thread,
 * but every message is structured-cloned (transfer lists honored) and delivered
 * on a later turn of the event loop, so ordering, back-pressure and
 * `DataCloneError`s match a real worker. It is how a source run (no built
 * worker entry) executes the same protocol as the shipped app.
 */

import { EventEmitter } from "node:events";
import type { TransferListItem } from "node:worker_threads";

import { noteSuppressedError } from "../utils/unknown-error.js";
import type { RpcPort } from "./worker-rpc-wire.js";
import type { RpcWorker } from "./worker-rpc-client.js";

/** What the peer returns to be told when its "thread" is terminated. */
export interface LoopbackPeer {
  dispose?(): void;
}

type Listener = (message: unknown) => void;

class LoopbackWorker extends EventEmitter implements RpcWorker {
  private readonly peerListeners: Listener[] = [];
  private alive = true;
  private peer: LoopbackPeer | void = undefined;

  constructor(start: (port: RpcPort) => LoopbackPeer | void) {
    super();
    const port: RpcPort = {
      postMessage: (message, transfer) =>
        this.deliver(message, transfer, (clone) => this.emit("message", clone)),
      on: (_event, listener) => void this.peerListeners.push(listener)
    };
    this.peer = start(port);
  }

  postMessage(value: unknown, transfer?: readonly TransferListItem[]): void {
    this.deliver(value, transfer, (clone) => {
      for (const listener of this.peerListeners) listener(clone);
    });
  }

  terminate(): Promise<number> {
    if (!this.alive) return Promise.resolve(1);
    this.alive = false;
    try {
      this.peer?.dispose?.();
    } catch (error) {
      noteSuppressedError("worker-rpc-loopback.dispose", error, "best-effort");
    }
    setImmediate(() => this.emit("exit", 1));
    return Promise.resolve(1);
  }

  private deliver(
    message: unknown,
    transfer: readonly TransferListItem[] | undefined,
    receive: Listener
  ): void {
    const clone = structuredClone(
      message,
      transfer ? { transfer: [...transfer] as ArrayBuffer[] } : undefined
    );
    setImmediate(() => {
      if (this.alive) receive(clone);
    });
  }
}

export function spawnLoopbackWorker(start: (port: RpcPort) => LoopbackPeer | void): RpcWorker {
  return new LoopbackWorker(start);
}
