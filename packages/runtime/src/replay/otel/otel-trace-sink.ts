/**
 * Trace-plane sink → OpenTelemetry spans and metrics.
 *
 * Not a second instrumentation: it reads the same redacted event stream the
 * session trace JSONL gets (`ReplayTraceRecorder.addSink`) and derives
 *
 *   mokun.submit (root, one trace per submit)
 *     └ mokun.turn (one per `context` event = one model call cycle)
 *         ├ chat <model>  (provider_finish / provider_error: tokens, cost, duration)
 *         └ tool <name>   (tool_call → tool_result)
 *
 * plus delta counters `mokun.token.usage`, `mokun.cost.usage`,
 * `mokun.tool.calls`, `mokun.provider.requests`. Prompt and tool CONTENT is
 * exported only with `OTEL_LOG_USER_PROMPTS=1`, truncated, after the trace
 * plane's secret redaction.
 */

import { randomBytes } from "node:crypto";

import type { ReplayTraceSink } from "../../agent/trace/trace-recorder.js";
import type { ReplayTraceEventV1 } from "../../agent/trace/types.js";
import type { OtelAttributes, OtlpHttpJsonExporter } from "./otlp-exporter.js";

const CONTENT_ATTRIBUTE_CHARS = 4_096; // @provenance cap
const ERROR_MESSAGE_CHARS = 256; // @provenance cap

interface OpenSpan {
  spanId: string;
  startMs: number;
  attributes: OtelAttributes;
}

interface OpenSubmit extends OpenSpan {
  traceId: string;
  submitId: string | undefined;
  turns: number;
}

interface OpenTool extends OpenSpan {
  name: string;
  parentSpanId: string;
}

function hexId(bytes: number): string {
  return randomBytes(bytes).toString("hex");
}

function eventMs(event: { recordedAt?: string }): number {
  const parsed = event.recordedAt ? Date.parse(event.recordedAt) : NaN;
  return Number.isFinite(parsed) ? parsed : Date.now();
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

export interface OtelTraceSinkOptions {
  sessionId: string;
  serviceVersion?: string;
  /** The replay trace id — links an OTel trace back to the JSONL file. */
  replayTraceId?: string;
}

export class OtelTraceSink implements ReplayTraceSink {
  private submit: OpenSubmit | null = null;
  private turn: OpenSpan | null = null;
  private readonly tools = new Map<string, OpenTool>();
  private model: string | undefined;
  private readonly resource: OtelAttributes;

  constructor(
    private readonly exporter: OtlpHttpJsonExporter,
    private readonly options: OtelTraceSinkOptions
  ) {
    const config = exporter.config;
    this.resource = {
      ...config.resourceAttributes,
      "service.name": config.serviceName,
      ...(options.serviceVersion ? { "service.version": options.serviceVersion } : {}),
      "session.id": options.sessionId
    };
  }

  flush(): void {
    this.exporter.nudge();
  }

  onEvent(event: ReplayTraceEventV1): void {
    switch (event.type) {
      case "trace_header":
        return;
      case "context":
        this.ensureSubmit(event.submitId, eventMs(event));
        this.model = event.model ?? this.model;
        this.startTurn(eventMs(event));
        return;
      case "prefix_stability":
        if (this.turn) {
          this.turn.attributes["mokun.prefix.reuse_percent"] = event.reusePercent;
          this.turn.attributes["mokun.prefix.turn_class"] = event.turnClass;
        }
        return;
      case "provider_finish":
      case "provider_error":
        this.ensureSubmit(event.submitId, eventMs(event));
        this.recordProvider(event);
        return;
      case "tool_call":
        this.ensureSubmit(event.submitId, eventMs(event));
        this.startTool(event);
        return;
      case "tool_result":
        this.endTool(event);
        return;
      case "submit_telemetry":
        if (this.submit) this.absorbSummary(event.summary);
        return;
      case "run_finish":
        this.finishSubmit(eventMs(event), event.outcome);
        this.exporter.nudge();
        return;
      default:
        return;
    }
  }

  private ensureSubmit(submitId: string | undefined, atMs: number): void {
    if (this.submit && submitId && this.submit.submitId && this.submit.submitId !== submitId) {
      this.finishSubmit(atMs, "superseded");
    }
    if (this.submit) {
      this.submit.submitId ??= submitId;
      return;
    }
    if (!submitId) return;
    this.submit = {
      traceId: hexId(16),
      spanId: hexId(8),
      startMs: atMs,
      submitId,
      turns: 0,
      attributes: {
        "session.id": this.options.sessionId,
        "mokun.submit_id": submitId,
        ...(this.options.replayTraceId
          ? { "mokun.replay_trace_id": this.options.replayTraceId }
          : {})
      }
    };
  }

  private startTurn(atMs: number): void {
    if (!this.submit) return;
    this.endTurn(atMs);
    this.submit.turns += 1;
    this.turn = {
      spanId: hexId(8),
      startMs: atMs,
      attributes: {
        "mokun.turn.index": this.submit.turns,
        ...(this.model ? { "gen_ai.request.model": this.model } : {})
      }
    };
  }

  private endTurn(atMs: number): void {
    if (!this.submit || !this.turn) return;
    this.closeTools(atMs, this.turn.spanId);
    this.emit(this.turn, this.submit.spanId, "mokun.turn", 1, atMs);
    this.turn = null;
  }

  private parentSpanId(): string | undefined {
    return this.turn?.spanId ?? this.submit?.spanId;
  }

  private recordProvider(
    event: Extract<ReplayTraceEventV1, { type: "provider_finish" | "provider_error" }>
  ): void {
    const endMs = eventMs(event);
    const model = event.model ?? this.model ?? "unknown";
    const usage = event.usage ?? {};
    const failed = event.type === "provider_error";
    const parent = this.parentSpanId();
    if (this.submit && parent) {
      this.emit(
        {
          spanId: hexId(8),
          startMs: endMs - Math.max(0, event.durationMs ?? 0),
          attributes: {
            "gen_ai.operation.name": "chat",
            "gen_ai.request.model": model,
            "gen_ai.usage.input_tokens": usage.promptTokens,
            "gen_ai.usage.output_tokens": usage.completionTokens,
            "gen_ai.usage.cache_read.input_tokens": usage.cachedTokens,
            "mokun.cost_usd": usage.costUsd,
            ...(usage.costEstimated ? { "mokun.cost_estimated": true } : {}),
            "mokun.finish_reason": event.finishReason,
            "mokun.first_output_ms": event.firstOutputMs,
            ...(failed ? { "error.type": "provider_error" } : {})
          }
        },
        parent,
        `chat ${model}`,
        3,
        endMs,
        failed
          ? { code: 2, message: clip(event.error ?? "provider error", ERROR_MESSAGE_CHARS) }
          : undefined
      );
    }
    const base = { "gen_ai.request.model": model, "session.id": this.options.sessionId };
    this.counter("mokun.provider.requests", "{request}", "Model requests", 1, {
      ...base,
      success: !failed
    });
    const tokens: Array<[string, number | undefined]> = [
      ["input", usage.promptTokens],
      ["output", usage.completionTokens],
      ["cacheRead", usage.cachedTokens]
    ];
    for (const [type, count] of tokens) {
      if (count)
        this.counter("mokun.token.usage", "{token}", "Tokens used", count, { ...base, type });
    }
    if (usage.costUsd) {
      this.counter(
        "mokun.cost.usage",
        "USD",
        "Model cost (provider-reported or list-price estimate)",
        usage.costUsd,
        { ...base, estimated: usage.costEstimated === true },
        "double"
      );
    }
  }

  private startTool(event: Extract<ReplayTraceEventV1, { type: "tool_call" }>): void {
    const parent = this.parentSpanId();
    if (!parent) return;
    const logContent = this.exporter.config.logContent;
    this.tools.set(event.callId, {
      spanId: hexId(8),
      startMs: eventMs(event),
      name: event.toolName,
      parentSpanId: parent,
      attributes: {
        "gen_ai.tool.name": event.toolName,
        "gen_ai.tool.call.id": event.callId,
        "mokun.tool.replay_mode": event.mode,
        "mokun.tool.guard_verdict": event.guardVerdict,
        ...(logContent
          ? { "mokun.tool.arguments": clip(event.rawArguments, CONTENT_ATTRIBUTE_CHARS) }
          : {})
      }
    });
  }

  private endTool(event: Extract<ReplayTraceEventV1, { type: "tool_result" }>): void {
    const open = this.tools.get(event.callId);
    if (!open) return;
    this.tools.delete(event.callId);
    open.attributes["mokun.tool.output_bytes"] = Buffer.byteLength(event.output, "utf8");
    if (this.exporter.config.logContent) {
      open.attributes["mokun.tool.output"] = clip(event.output, CONTENT_ATTRIBUTE_CHARS);
    }
    const failed = event.isError === true;
    this.emit(
      open,
      open.parentSpanId,
      `tool ${open.name}`,
      1,
      eventMs(event),
      failed ? { code: 2 } : undefined
    );
    this.counter("mokun.tool.calls", "{call}", "Tool calls", 1, {
      "gen_ai.tool.name": open.name,
      "session.id": this.options.sessionId,
      success: !failed
    });
  }

  private closeTools(atMs: number, parentSpanId: string): void {
    for (const [callId, open] of this.tools) {
      if (open.parentSpanId !== parentSpanId) continue;
      this.tools.delete(callId);
      open.attributes["mokun.tool.unfinished"] = true;
      this.emit(open, open.parentSpanId, `tool ${open.name}`, 1, atMs);
    }
  }

  private absorbSummary(summary: object): void {
    if (!this.submit) return;
    for (const [key, raw] of Object.entries(summary)) {
      if (typeof raw === "number" && Number.isFinite(raw)) {
        this.submit.attributes[`mokun.submit.${key}`] = raw;
      }
    }
  }

  private finishSubmit(atMs: number, outcome: string): void {
    if (!this.submit) return;
    this.endTurn(atMs);
    this.closeTools(atMs, this.submit.spanId);
    this.submit.attributes["mokun.outcome"] = outcome;
    this.submit.attributes["mokun.turns"] = this.submit.turns;
    this.emit(
      this.submit,
      undefined,
      "mokun.submit",
      2,
      atMs,
      outcome === "failed" ? { code: 2, message: "run failed" } : undefined
    );
    this.submit = null;
    this.model = undefined;
  }

  private emit(
    span: OpenSpan,
    parentSpanId: string | undefined,
    name: string,
    kind: 1 | 2 | 3,
    endMs: number,
    status?: { code: 1 | 2; message?: string }
  ): void {
    if (!this.submit) return;
    this.exporter.enqueueSpan({
      resource: this.resource,
      traceId: this.submit.traceId,
      spanId: span.spanId,
      ...(parentSpanId ? { parentSpanId } : {}),
      name,
      kind,
      startMs: span.startMs,
      endMs,
      attributes: span.attributes,
      ...(status ? { status } : {})
    });
  }

  private counter(
    name: string,
    unit: string,
    description: string,
    value: number,
    attributes: OtelAttributes,
    valueType: "int" | "double" = "int"
  ): void {
    this.exporter.addCounter({
      resource: this.resource,
      name,
      unit,
      description,
      value,
      attributes,
      valueType
    });
  }
}
