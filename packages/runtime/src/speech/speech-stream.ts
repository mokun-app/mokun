/**
 * One speech stream: a bounded queue of encoded frames between the runtime's
 * producer (read-aloud or a talk session) and at most one HTTP consumer
 * (`speech-stream-route.ts`). A stream is cancelled when its consumer never
 * comes or goes away, when it idles, or when it falls too far behind.
 */

import { randomUUID } from "node:crypto";
import {
  encodeSpeechFrame,
  type SpeechEndReason,
  type SpeechFrameDraft,
  type SpeechFrameHeader
} from "./speech-wire.js";

/**
 * How long a stream waits for its client to open the body before it is cancelled.
 * @provenance design
 */
const ATTACH_TIMEOUT_MS = 15_000;

/**
 * How long a stream outlives its client's connection (a phone changing network)
 * before it is cancelled.
 * @provenance design
 */
const RECONNECT_GRACE_MS = 20_000;

/**
 * A read-aloud stream with no new frame for this long is over: the engine hung
 * or its client stopped reading. Talk streams wait for the user and never idle out.
 * @provenance design
 */
const READ_ALOUD_IDLE_MS = 60_000;

/**
 * Bytes a consumer may lag behind before the stream is cancelled (about two
 * minutes of 44.1 kHz s16le audio).
 * @provenance cap
 */
const MAX_QUEUED_BYTES = 12 * 1024 * 1024;

export type SpeechStreamKind = "read_aloud" | "talk";

/** What a stream writes to: the HTTP response, narrowed to what the stream needs. */
export interface SpeechStreamSink {
  /** `false` = the sink's buffer is full; wait for `drain`. */
  write(bytes: Buffer): boolean;
  end(): void;
  onDrain(listener: () => void): void;
}

export interface SpeechStreamOptions {
  sessionId: string;
  kind: SpeechStreamKind;
  /** Test seam: replaces the attach window. */
  attachTimeoutMs?: number;
  /** Test seam: replaces the reconnect grace. */
  graceMs?: number;
  /** Test seam: replaces the read-aloud idle limit. */
  idleMs?: number;
  onClosed?: (stream: SpeechStream) => void;
}

export class SpeechStream {
  readonly id = randomUUID();
  readonly sessionId: string;
  readonly kind: SpeechStreamKind;
  /** Aborts with the stream: producers stop their synthesis on it. */
  private readonly abort = new AbortController();
  private seq = 0;
  private queue: Buffer[] = [];
  private queuedBytes = 0;
  private sink: SpeechStreamSink | null = null;
  private waitingForDrain = false;
  private closed = false;
  private released = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private endReason: SpeechEndReason | null = null;

  constructor(private readonly options: SpeechStreamOptions) {
    this.sessionId = options.sessionId;
    this.kind = options.kind;
    this.arm(options.attachTimeoutMs ?? ATTACH_TIMEOUT_MS, () => this.cancel("idle"));
  }

  get signal(): AbortSignal {
    return this.abort.signal;
  }

  /** A client already reads the body. */
  get hasConsumer(): boolean {
    return this.sink !== null;
  }

  get isClosed(): boolean {
    return this.closed;
  }

  /** Stamps `seq` and queues the frame; `false` once the stream is closed. */
  push(draft: SpeechFrameDraft, payload?: Buffer): boolean {
    if (this.closed) return false;
    const header = { ...draft, seq: this.seq++ } as SpeechFrameHeader;
    const frame = encodeSpeechFrame(header, payload);
    this.queue.push(frame);
    this.queuedBytes += frame.length;
    if (this.queuedBytes > MAX_QUEUED_BYTES && this.sink === null) {
      this.cancel("overflow");
      return false;
    }
    this.flush();
    if (this.queuedBytes > MAX_QUEUED_BYTES) {
      this.cancel("overflow");
      return false;
    }
    if (this.kind === "read_aloud") {
      this.arm(this.options.idleMs ?? READ_ALOUD_IDLE_MS, () => this.cancel("idle"));
    }
    return true;
  }

  /** The consumer opened the body; frames queued so far go out first (also those of a stream that already ended). */
  attach(sink: SpeechStreamSink): boolean {
    if (this.sink !== null || this.released || (this.closed && this.queue.length === 0)) {
      return false;
    }
    this.sink = sink;
    this.clearTimer();
    sink.onDrain(() => {
      this.waitingForDrain = false;
      this.flush();
    });
    this.flush();
    return true;
  }

  /** The consumer's connection went away. */
  detach(): void {
    if (this.sink === null) return;
    this.sink = null;
    this.waitingForDrain = false;
    if (this.closed) return this.release();
    if (this.kind === "read_aloud") this.cancel("client_disconnected");
    else {
      this.arm(this.options.graceMs ?? RECONNECT_GRACE_MS, () =>
        this.cancel("client_disconnected")
      );
    }
  }

  /** The producer finished: an `end` frame, then the body closes once the queue is out. */
  end(reason: SpeechEndReason): void {
    if (this.closed) return;
    this.push({ kind: "end", reason });
    this.finish(reason);
  }

  /** Stop at once: producers abort, whatever is still queued is dropped. */
  cancel(reason: SpeechEndReason): void {
    if (this.closed) return;
    this.queue = [encodeSpeechFrame({ kind: "end", seq: this.seq++, reason })];
    this.queuedBytes = this.queue[0]?.length ?? 0;
    this.finish(reason);
  }

  get endedWith(): SpeechEndReason | null {
    return this.endReason;
  }

  private finish(reason: SpeechEndReason): void {
    this.closed = true;
    this.endReason = reason;
    this.clearTimer();
    this.abort.abort();
    this.flush();
    // Frames nobody collected are dropped after the attach window.
    if (!this.released && this.sink === null) {
      this.arm(this.options.attachTimeoutMs ?? ATTACH_TIMEOUT_MS, () => this.release());
    }
  }

  private release(): void {
    if (this.released) return;
    this.released = true;
    this.queue = [];
    this.queuedBytes = 0;
    this.clearTimer();
    this.options.onClosed?.(this);
  }

  private flush(): void {
    const sink = this.sink;
    if (!sink || this.waitingForDrain) return;
    while (this.queue.length > 0) {
      const frame = this.queue.shift() as Buffer;
      this.queuedBytes -= frame.length;
      if (!sink.write(frame)) {
        this.waitingForDrain = true;
        return;
      }
    }
    if (this.closed) {
      this.sink = null;
      sink.end();
      this.release();
    }
  }

  private arm(ms: number, onExpire: () => void): void {
    this.clearTimer();
    this.timer = setTimeout(onExpire, ms);
    this.timer.unref?.();
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
