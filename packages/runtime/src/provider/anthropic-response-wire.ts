/**
 * Anthropic Messages response side: the native assistant layout a turn is
 * recorded as (`provider-continuation`), from a whole response or a stream.
 */

import type { ChatCompletionResponse, ProviderToolCall } from "./openai-provider-types.js";
import type { ContinuationItem, ProviderContinuation } from "./provider-continuation.js";
import { finishChoiceFields, mapAnthropicStopReason } from "./finish-reason.js";
import { isRecord, asScalarString } from "../utils/unknown-record.js";
import { normalizeProviderUsage, toOpenAiResponseUsage } from "./provider-usage.js";

// ── Continuation (native assistant layout) ────────────────────────────────────

const NATIVE_BLOCK_TYPES = new Set(["thinking", "redacted_thinking", "text", "tool_use"]);

/**
 * One layout entry per native assistant block, in response order. Thinking and
 * text blocks are kept verbatim; a tool_use is only a reference by id — the
 * executed call (after Mokun's inbound rewrite/dedupe) supplies name + input,
 * because every replayed tool_use must pair with the result Mokun produced.
 */
export function anthropicLayoutItem(block: Record<string, unknown>): ContinuationItem | undefined {
  const type = block.type;
  if (typeof type !== "string" || !NATIVE_BLOCK_TYPES.has(type)) return undefined;
  if (type === "tool_use") {
    return typeof block.id === "string" ? { type, id: block.id } : undefined;
  }
  if (type === "text" && !(typeof block.text === "string" && block.text.length > 0)) {
    return undefined;
  }
  const { cache_control: _cacheControl, ...native } = block;
  return native;
}

function anthropicContinuation(items: ContinuationItem[]): ProviderContinuation[] | undefined {
  // A layout without thinking carries nothing the flat projection lacks.
  if (!items.some((item) => item.type === "thinking" || item.type === "redacted_thinking")) {
    return undefined;
  }
  return [{ wire: "anthropic-messages", origin: "", items }];
}

/**
 * Stream-side layout builder: `content_block_start` opens a block,
 * `thinking_delta` / `signature_delta` / `text_delta` fill it,
 * `content_block_stop` closes it, and `finish()` returns the turn's layout
 * (only when it holds thinking — same rule as the non-streaming parse).
 */
export class AnthropicStreamLayout {
  readonly #open = new Map<number, Record<string, unknown>>();
  readonly #items: ContinuationItem[] = [];

  start(index: number, block: Record<string, unknown> | undefined): void {
    if (!block || typeof block.type !== "string" || !NATIVE_BLOCK_TYPES.has(block.type)) return;
    this.#open.set(index, { ...block });
  }

  delta(index: number, delta: Record<string, unknown> | undefined): void {
    const block = this.#open.get(index);
    if (!block || !delta) return;
    const append = (field: string, value: unknown) => {
      if (typeof value !== "string" || !value) return;
      block[field] = `${typeof block[field] === "string" ? block[field] : ""}${value}`;
    };
    if (delta.type === "thinking_delta") append("thinking", delta.thinking);
    else if (delta.type === "signature_delta") block.signature = delta.signature;
    else if (delta.type === "text_delta") append("text", delta.text);
  }

  stop(index: number): void {
    const block = this.#open.get(index);
    this.#open.delete(index);
    const item = block ? anthropicLayoutItem(block) : undefined;
    if (item) this.#items.push(item);
  }

  finish(): ProviderContinuation[] | undefined {
    return anthropicContinuation([...this.#items]);
  }
}

// ── Response parsing ──────────────────────────────────────────────────────────

/**
 * `input_transformations` (preserved-thinking beta) lists thinking blocks the
 * API dropped or let through despite a failed binding check. A non-empty list
 * means Mokun rewrote a prefix a signed block depended on — measurable, not
 * fatal, so it is logged rather than retried.
 */
export function reportAnthropicInputTransformations(raw: unknown, model: string): void {
  if (!Array.isArray(raw) || raw.length === 0) return;
  const reasons = new Map<string, number>();
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const key = `${asScalarString(record.type, "unknown")}:${asScalarString(record.reason, "unknown")}`;
    reasons.set(key, (reasons.get(key) ?? 0) + 1);
  }
  const summary = [...reasons.entries()].map(([key, count]) => `${key}=${count}`).join(",");
  console.warn(`[provider] anthropic thinking input_transformations model=${model} ${summary}`);
}

export function fromAnthropicResponse(
  raw: Record<string, unknown>,
  model: string
): ChatCompletionResponse {
  const content = Array.isArray(raw.content) ? raw.content.filter(isRecord) : [];
  reportAnthropicInputTransformations(raw.input_transformations, model);
  let text = "";
  let reasoning = "";
  const toolCalls: ProviderToolCall[] = [];
  const layout: ContinuationItem[] = [];

  for (const block of content) {
    const item = anthropicLayoutItem(block);
    if (item) layout.push(item);
    if (block.type === "text") text += asScalarString(block.text);
    if (block.type === "thinking" && typeof block.thinking === "string") {
      reasoning += block.thinking;
    }
    if (block.type === "tool_use") {
      toolCalls.push({
        id: asScalarString(block.id),
        type: "function",
        function: { name: asScalarString(block.name), arguments: JSON.stringify(block.input ?? {}) }
      });
    }
  }

  const finish = mapAnthropicStopReason(raw.stop_reason ?? "end_turn", false);
  const usage = raw.usage ? normalizeProviderUsage(raw.usage, "anthropic_messages") : undefined;
  const continuation = anthropicContinuation(layout);

  return {
    id: typeof raw.id === "string" ? raw.id : "anthropic",
    model,
    choices: [
      {
        index: 0,
        message: {
          role: "assistant",
          content: text || null,
          ...(reasoning ? { reasoning_content: reasoning } : {}),
          ...(continuation ? { continuation } : {}),
          ...(toolCalls.length ? { tool_calls: toolCalls } : {})
        },
        ...finishChoiceFields(finish)
      }
    ],
    ...(usage ? { usage: toOpenAiResponseUsage(usage) } : {})
  };
}
