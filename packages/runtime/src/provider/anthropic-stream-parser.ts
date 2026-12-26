/**
 * Anthropic Messages SSE events → the `ChatCompletionChunk` shape the
 * orchestrator consumes. One instance per stream attempt.
 *
 * Usage is normalized through `provider-usage.ts` (Anthropic's `input_tokens`
 * excludes cache reads/writes). A message is finished by `message_delta` or,
 * for Anthropic-compatible proxies that omit it, by `message_stop`; a body
 * that ends before either is a dropped connection (the gateway raises it).
 */

import type { ChatCompletionChunk, StreamingTelemetryCallbacks } from "./openai-provider-types.js";
import { anthropicStreamEventError } from "./anthropic-transport.js";
import { asRecord } from "../utils/unknown-record.js";
import {
  AnthropicStreamLayout,
  reportAnthropicInputTransformations
} from "./anthropic-response-wire.js";
import { stampContinuationOrigin } from "./provider-continuation.js";
import { finishChoiceFields, mapAnthropicStopReason } from "./finish-reason.js";
import {
  normalizeProviderUsage,
  reportProviderUsage,
  type NormalizedProviderUsage
} from "./provider-usage.js";

type Chunk = ChatCompletionChunk;

function deltaChunk(delta: NonNullable<Chunk["choices"][number]["delta"]>): Chunk {
  return { choices: [{ index: 0, delta, finish_reason: null }] };
}

export class AnthropicStreamParser {
  private firstToken = false;
  private promptReported = false;
  private finished = false;
  private nextToolCallIndex = 0;
  private readonly toolCallIndexByBlockIndex = new Map<number, number>();
  private readonly layout = new AnthropicStreamLayout();

  constructor(
    private readonly model: string,
    private readonly origin: string,
    private readonly telemetry: StreamingTelemetryCallbacks | undefined
  ) {}

  /** True once `message_delta` or `message_stop` closed the message. */
  get messageFinished(): boolean {
    return this.finished;
  }

  /** Map one parsed SSE event; throws a provider error on an `error` event. */
  feed(ev: Record<string, unknown>): Chunk[] {
    switch (ev.type) {
      case "error":
        throw anthropicStreamEventError(ev);
      case "message_start":
        this.onMessageStart(asRecord(ev.message));
        return [];
      case "content_block_start":
        return this.onBlockStart(ev);
      case "content_block_delta":
        return this.onBlockDelta(ev);
      case "content_block_stop":
        if (typeof ev.index === "number") this.layout.stop(ev.index);
        return [];
      case "message_delta":
        return this.onMessageDelta(ev);
      case "message_stop":
        return this.finished ? [] : this.finish(undefined);
      default:
        return [];
    }
  }

  private markFirstToken(): void {
    if (this.firstToken) return;
    this.firstToken = true;
    this.telemetry?.onFirstToken?.(Date.now());
  }

  private onMessageStart(message: Record<string, unknown> | undefined): void {
    reportAnthropicInputTransformations(message?.input_transformations, this.model);
    const usage = normalizeProviderUsage(message?.usage, "anthropic_messages");
    if (usage.promptTokens !== undefined && usage.promptTokens > 0) this.promptReported = true;
    reportProviderUsage(usage, this.telemetry, { cacheStats: true });
    this.markFirstToken();
  }

  private onBlockStart(ev: Record<string, unknown>): Chunk[] {
    const block = asRecord(ev.content_block);
    const blockIndex = typeof ev.index === "number" ? ev.index : undefined;
    if (blockIndex === undefined) return [];
    this.layout.start(blockIndex, block);
    if (block?.type !== "tool_use") return [];
    const { id, name } = block;
    if (typeof id !== "string" || typeof name !== "string") return [];
    const index = this.nextToolCallIndex++;
    this.toolCallIndexByBlockIndex.set(blockIndex, index);
    return [
      deltaChunk({
        tool_calls: [
          {
            index,
            id,
            function: { name, arguments: "" }
          }
        ]
      })
    ];
  }

  private onBlockDelta(ev: Record<string, unknown>): Chunk[] {
    const delta = asRecord(ev.delta);
    const blockIndex = typeof ev.index === "number" ? ev.index : undefined;
    if (blockIndex !== undefined) this.layout.delta(blockIndex, delta);
    if (!delta) return [];
    if (delta.type === "text_delta") {
      if (typeof delta.text !== "string") return [];
      this.markFirstToken();
      this.telemetry?.onCompletionTokens?.(1);
      return [deltaChunk({ content: delta.text })];
    }
    if (
      delta.type === "thinking_delta" ||
      delta.type === "summary_delta" ||
      (typeof delta.thinking === "string" && delta.type !== "input_json_delta")
    ) {
      const thinking =
        (typeof delta.thinking === "string" ? delta.thinking : undefined) ??
        (typeof delta.text === "string" ? delta.text : undefined) ??
        "";
      if (!thinking) return [];
      this.markFirstToken();
      return [deltaChunk({ reasoning_content: thinking })];
    }
    if (delta.type === "input_json_delta" && blockIndex !== undefined) {
      const index = this.toolCallIndexByBlockIndex.get(blockIndex);
      if (index === undefined || typeof delta.partial_json !== "string") return [];
      return [
        deltaChunk({
          tool_calls: [{ index, function: { name: "", arguments: delta.partial_json } }]
        })
      ];
    }
    return [];
  }

  private onMessageDelta(ev: Record<string, unknown>): Chunk[] {
    reportAnthropicInputTransformations(ev.input_transformations, this.model);
    const usage = normalizeProviderUsage(ev.usage, "anthropic_messages");
    if (usage.completionTokens !== undefined) {
      this.telemetry?.onCompletionTokens?.(-usage.completionTokens);
    }
    // `message_start` owns the prompt side; a delta only fills it in for
    // proxies that report the prompt late.
    const report: NormalizedProviderUsage = this.promptReported
      ? usage.completionTokens !== undefined
        ? { completionTokens: usage.completionTokens }
        : {}
      : usage;
    if (report.promptTokens !== undefined && report.promptTokens > 0) this.promptReported = true;
    reportProviderUsage(report, this.telemetry, { cacheStats: true });
    return this.finish(asRecord(ev.delta)?.stop_reason);
  }

  private finish(stopReason: unknown): Chunk[] {
    this.finished = true;
    const chunks: Chunk[] = [];
    const continuation = stampContinuationOrigin(this.layout.finish(), this.origin);
    if (continuation) chunks.push(deltaChunk({ continuation }));
    const mapped = mapAnthropicStopReason(stopReason, this.nextToolCallIndex > 0);
    chunks.push({ choices: [{ index: 0, delta: {}, ...finishChoiceFields(mapped) }] });
    return chunks;
  }
}
