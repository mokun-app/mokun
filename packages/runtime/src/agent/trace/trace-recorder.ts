import { appendFile, chmod, mkdir } from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";

import { unknownErrorMessage, noteSuppressedError } from "../../utils/unknown-error.js";
import { ReplayRedactor } from "../../utils/redaction.js";
import {
  REPLAY_TRACE_VERSION,
  type ReplayTraceEventV1,
  type ReplayTraceHeaderV1
} from "./types.js";

export function hashReplayValue(value: unknown): string {
  return createHash("sha256")
    .update(typeof value === "string" ? value : JSON.stringify(value))
    .digest("hex");
}

/**
 * Live consumer of the trace stream (e.g. the OTLP exporter). Receives every
 * stamped event AFTER redaction — exactly the bytes the JSONL file gets. A sink
 * must never block or throw into the loop; `flush` is a non-blocking nudge.
 */
export interface ReplayTraceSink {
  onEvent(event: ReplayTraceEventV1): void;
  flush?(): void;
}

type WithoutTraceMetadata<T> = T extends unknown ? Omit<T, "sequence" | "recordedAt"> : never;
type ReplayRecordInput = WithoutTraceMetadata<Exclude<ReplayTraceEventV1, ReplayTraceHeaderV1>>;

export class ReplayTraceRecorder {
  readonly traceId: string;
  private sequence = 0;
  private queue: Promise<void> = Promise.resolve();
  private writeFailureReported = false;
  private readonly redactor = new ReplayRedactor();
  private readonly mirrors: ReplayTraceRecorder[] = [];
  private readonly sinks: ReplayTraceSink[] = [];
  /** Events since the last `run_finish`: the submit being recorded, for its telemetry summary. */
  private submitEvents: ReplayTraceEventV1[] = [];
  /** Every event of the recorder's life; kept only on request (eval harness). */
  private readonly sessionEvents: ReplayTraceEventV1[] = [];
  private readonly retainSession: boolean;
  private pendingLines: string[] = [];
  private drainQueued = false;
  /** The trace directory exists with private permissions. */
  private fileReady = false;
  /** The model's own version of calls the harness rewrote, until their `tool_call` event. */
  private readonly modelToolCalls = new Map<string, { name: string; arguments: string }>();

  constructor(
    readonly filePath: string,
    options: {
      traceId?: string;
      sessionId?: string;
      harnessBuild?: string;
      retainSession?: boolean;
    } = {}
  ) {
    this.retainSession = options.retainSession === true;
    this.traceId = options.traceId ?? randomUUID();
    const header: ReplayTraceHeaderV1 = {
      type: "trace_header",
      version: REPLAY_TRACE_VERSION,
      traceId: this.traceId,
      createdAt: new Date().toISOString(),
      ...(options.sessionId ? { sessionId: options.sessionId } : {}),
      ...(options.harnessBuild ? { harnessBuild: options.harnessBuild } : {})
    };
    this.enqueueLine(`${JSON.stringify(this.redactor.redact(header))}\n`);
  }

  /** Dual-write to a second path (session-sibling + soak traces/). */
  mirrorTo(other: ReplayTraceRecorder): void {
    this.mirrors.push(other);
  }

  /** Stream every recorded event (redacted) to a live sink. */
  addSink(sink: ReplayTraceSink): void {
    this.sinks.push(sink);
  }

  /** Events recorded since the last `run_finish` (header excluded). Used by submit_telemetry. */
  getSubmitEvents(): readonly ReplayTraceEventV1[] {
    return this.submitEvents;
  }

  /** Every event recorded (header excluded); empty unless the recorder was built with `retainSession`. */
  getSessionEvents(): readonly ReplayTraceEventV1[] {
    return this.sessionEvents;
  }

  /**
   * Remember what the model wrote for a call the harness rewrote before running
   * it. The first note per call wins (later rewrites see an already rewritten
   * call); the call's `tool_call` event carries whatever still differs.
   */
  noteModelToolCall(callId: string, call: { name: string; arguments: string }): void {
    if (!callId || this.modelToolCalls.has(callId)) return;
    this.modelToolCalls.set(callId, { name: call.name, arguments: call.arguments });
  }

  record(input: ReplayRecordInput): void {
    const event = input.type === "tool_call" ? this.withModelToolCall(input) : input;
    // Calls a turn dropped before running never get a tool_call event.
    if (event.type === "run_finish") this.modelToolCalls.clear();
    const stamped = {
      ...event,
      sequence: ++this.sequence,
      recordedAt: new Date().toISOString()
    } as ReplayTraceEventV1;
    this.submitEvents.push(stamped);
    if (this.retainSession) this.sessionEvents.push(stamped);
    if (event.type === "run_finish") this.submitEvents = [];
    const linePayload = this.redactor.redact(stamped);
    const line = `${JSON.stringify(linePayload)}\n`;
    this.enqueueLine(line);
    for (const mirror of this.mirrors) {
      mirror.enqueueLine(line);
    }
    for (const sink of this.sinks) {
      try {
        sink.onEvent(linePayload);
      } catch (error) {
        console.warn(`[trace] sink dropped ${stamped.type}: ${unknownErrorMessage(error)}`);
      }
    }
  }

  private withModelToolCall(
    event: Extract<ReplayRecordInput, { type: "tool_call" }>
  ): Extract<ReplayRecordInput, { type: "tool_call" }> {
    const model = this.modelToolCalls.get(event.callId);
    if (!model) return event;
    this.modelToolCalls.delete(event.callId);
    return {
      ...event,
      ...(model.name !== event.toolName ? { rewrittenFrom: model.name } : {}),
      ...(model.arguments !== event.rawArguments ? { modelArguments: model.arguments } : {})
    };
  }

  async flush(): Promise<void> {
    for (const sink of this.sinks) sink.flush?.();
    await this.queue;
    await Promise.all(this.mirrors.map((m) => m.flush()));
  }

  /**
   * Lines recorded in the same turn of the event loop reach the file as one
   * append. A failed write drops that batch only: a rejected queue would skip
   * every later write and surface as an unhandled rejection.
   */
  private enqueueLine(line: string): void {
    this.pendingLines.push(line);
    if (this.drainQueued) return;
    this.drainQueued = true;
    this.queue = this.queue
      .then(async () => {
        this.drainQueued = false;
        const text = this.pendingLines.join("");
        this.pendingLines = [];
        await this.writeText(text);
      })
      .catch((error: unknown) => {
        if (this.writeFailureReported) return;
        this.writeFailureReported = true;
        console.warn(
          `[trace] write to ${this.filePath} failed, lines dropped: ${unknownErrorMessage(error)}`
        );
      });
  }

  private async writeText(text: string): Promise<void> {
    if (this.fileReady) {
      try {
        await appendFile(this.filePath, text, { encoding: "utf8", mode: 0o600 });
        return;
      } catch (error) {
        // The trace directory vanished under us: recreate it below.
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        this.fileReady = false;
      }
    }
    await mkdir(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
    await chmod(path.dirname(this.filePath), 0o700).catch((error: unknown) => {
      noteSuppressedError("trace-recorder.writeText", error, "best-effort");
      return undefined;
    });
    await appendFile(this.filePath, text, { encoding: "utf8", mode: 0o600 });
    await chmod(this.filePath, 0o600).catch((error: unknown) => {
      noteSuppressedError("trace-recorder.writeText-2", error, "best-effort");
      return undefined;
    });
    this.fileReady = true;
  }
}
