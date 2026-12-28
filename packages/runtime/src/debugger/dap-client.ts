/**
 * One connection to a debug adapter: requests by sequence number, events, and
 * the refusal of what an adapter may ask of its client. The adapter is reached
 * over the stdio of its process or over the socket it dials back on.
 */

import type { Readable, Writable } from "node:stream";

import { encodeFrame, FrameReader } from "../utils/content-length-frames.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import type { DapEvent } from "./dap-types.js";

interface DapMessage {
  seq?: number;
  type?: "request" | "response" | "event";
  command?: string;
  event?: string;
  request_seq?: number;
  success?: boolean;
  message?: string;
  body?: unknown;
}

interface PendingRequest {
  resolve: (body: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/** What the adapter answered to a request it did not carry out. */
export class DapRequestError extends Error {}

function refusalText(message: DapMessage): string {
  const detail = (message.body as { error?: { format?: unknown } } | undefined)?.error?.format;
  if (typeof detail === "string" && detail) return detail;
  return message.message || `the debugger refused ${message.command ?? "the request"}`;
}

export class DapClient {
  private nextSeq = 1;
  private readonly pending = new Map<number, PendingRequest>();
  private closedReason: string | null = null;

  constructor(
    input: Readable,
    private readonly output: Writable,
    private readonly onEvent: (event: DapEvent) => void
  ) {
    const reader = new FrameReader((body) => this.receive(body));
    input.on("data", (chunk: Buffer) => reader.push(chunk));
    output.on("error", (error) => noteSuppressedError("dap-client.write", error, "probe"));
  }

  request<T>(command: string, args: Record<string, unknown>, timeoutMs: number): Promise<T> {
    if (this.closedReason !== null) return Promise.reject(new Error(this.closedReason));
    const seq = this.nextSeq++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(seq);
        reject(new Error(`the debugger did not answer ${command} within ${timeoutMs} ms`));
      }, timeoutMs);
      this.pending.set(seq, { resolve: resolve as (body: unknown) => void, reject, timer });
      this.output.write(encodeFrame({ seq, type: "request", command, arguments: args }));
    });
  }

  /** The adapter is gone: everything that waits on it fails with the reason. */
  close(reason: string): void {
    this.closedReason ??= reason;
    for (const { reject, timer } of this.pending.values()) {
      clearTimeout(timer);
      reject(new Error(this.closedReason));
    }
    this.pending.clear();
  }

  private receive(raw: string): void {
    let message: DapMessage;
    try {
      message = JSON.parse(raw) as DapMessage;
    } catch (error) {
      noteSuppressedError("dap-client.receive", error, "probe");
      return;
    }
    if (message.type === "event" && message.event) {
      this.onEvent({
        event: message.event,
        body: (message.body ?? {}) as Record<string, unknown>
      });
    } else if (message.type === "response") {
      this.settle(message);
    } else if (message.type === "request") {
      // An adapter may ask to open a terminal or a second session: neither exists here.
      this.output.write(
        encodeFrame({
          seq: this.nextSeq++,
          type: "response",
          request_seq: message.seq,
          command: message.command,
          success: false,
          message: "not supported"
        })
      );
    }
  }

  private settle(message: DapMessage): void {
    const waiting = this.pending.get(message.request_seq ?? -1);
    if (!waiting) return;
    this.pending.delete(message.request_seq ?? -1);
    clearTimeout(waiting.timer);
    if (message.success === false) waiting.reject(new DapRequestError(refusalText(message)));
    else waiting.resolve(message.body ?? {});
  }
}
