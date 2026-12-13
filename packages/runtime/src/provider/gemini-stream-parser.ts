/**
 * Gemini `streamGenerateContent?alt=sse` chunks → the `ChatCompletionChunk`
 * shape the orchestrator consumes. One instance per stream attempt; the
 * non-streaming `generateContent` response is the same object, fed once.
 *
 * - `thought: true` text parts → `reasoning_content`; other text → `content`.
 * - `functionCall` parts arrive whole → one complete tool-call delta, with a
 *   deterministic id when Gemini sends none (`synthesizeGeminiCallId`).
 * - `thoughtSignature` on any part → the `gemini-parts` continuation.
 * - `usageMetadata` is cumulative on every chunk; the last one is reported
 *   once through `provider-usage.ts`.
 * - A body that ends without a `finishReason` is a dropped connection; the
 *   gateway raises it so turn recovery can retry.
 */

import { randomUUID } from "node:crypto";
import type {
  ChatCompletionChunk,
  ChatCompletionResponse,
  ProviderToolCall,
  StreamingTelemetryCallbacks
} from "./openai-provider-types.js";
import {
  GeminiPartsLayout,
  synthesizeGeminiCallId,
  type GeminiPart
} from "./gemini-content-wire.js";
import { geminiStreamError } from "./gemini-transport.js";
import { finishChoiceFields, mapGeminiFinishReason } from "./finish-reason.js";
import { stampContinuationOrigin } from "./provider-continuation.js";
import {
  normalizeProviderUsage,
  reportProviderUsage,
  toOpenAiResponseUsage,
  type NormalizedProviderUsage
} from "./provider-usage.js";
import { asRecord, asScalarString } from "../utils/unknown-record.js";

type Chunk = ChatCompletionChunk;

function deltaChunk(delta: NonNullable<Chunk["choices"][number]["delta"]>): Chunk {
  return { choices: [{ index: 0, delta, finish_reason: null }] };
}

export class GeminiStreamParser {
  private firstToken = false;
  private finishReason: string | undefined;
  private callCount = 0;
  private usage: unknown;
  private responseKey: string | undefined;
  private readonly fallbackKey = randomUUID();
  private readonly layout = new GeminiPartsLayout();

  constructor(
    private readonly origin: string,
    private readonly telemetry: StreamingTelemetryCallbacks | undefined
  ) {}

  /** True once a candidate reported a `finishReason`. */
  get messageFinished(): boolean {
    return this.finishReason !== undefined;
  }

  /** Map one parsed chunk; throws a provider error on an in-stream `error`. */
  feed(ev: Record<string, unknown>): Chunk[] {
    if (ev.error !== undefined) throw geminiStreamError(ev.error);
    if (!this.responseKey && typeof ev.responseId === "string" && ev.responseId) {
      this.responseKey = ev.responseId;
    }
    if (ev.usageMetadata !== undefined) this.usage = ev.usageMetadata;
    const candidates = Array.isArray(ev.candidates) ? ev.candidates : [];
    const blockReason = asRecord(ev.promptFeedback)?.blockReason;
    if (candidates.length === 0 && typeof blockReason === "string") {
      throw new Error(`Gemini blocked the prompt (${blockReason})`);
    }
    const candidate = asRecord(candidates[0]);
    const parts = asRecord(candidate?.content)?.parts;
    const chunks: Chunk[] = [];
    for (const raw of Array.isArray(parts) ? parts : []) {
      const part = asRecord(raw) as GeminiPart | undefined;
      if (part) chunks.push(...this.onPart(part));
    }
    if (typeof candidate?.finishReason === "string" && candidate.finishReason) {
      this.finishReason = candidate.finishReason;
    }
    return chunks;
  }

  private markFirstToken(): void {
    if (this.firstToken) return;
    this.firstToken = true;
    this.telemetry?.onFirstToken?.(Date.now());
  }

  private onPart(part: GeminiPart): Chunk[] {
    const call = asRecord(part.functionCall);
    if (call) {
      const index = this.callCount++;
      const id =
        typeof call.id === "string" && call.id
          ? call.id
          : synthesizeGeminiCallId(this.responseKey ?? this.fallbackKey, index);
      this.layout.functionCall(id, part.thoughtSignature);
      this.markFirstToken();
      return [
        deltaChunk({
          tool_calls: [
            {
              index,
              id,
              function: {
                name: asScalarString(call.name),
                arguments: JSON.stringify(call.args ?? {})
              }
            }
          ]
        })
      ];
    }
    if (typeof part.text !== "string" && !part.thoughtSignature) return [];
    this.layout.text(part);
    const text = typeof part.text === "string" ? part.text : "";
    if (!text) return [];
    this.markFirstToken();
    if (part.thought === true) return [deltaChunk({ reasoning_content: text })];
    this.telemetry?.onCompletionTokens?.(1);
    return [deltaChunk({ content: text })];
  }

  /** Final chunks (continuation, usage, finish) once the body ended cleanly. */
  end(): Chunk[] {
    const usage: NormalizedProviderUsage = normalizeProviderUsage(
      this.usage,
      "gemini_generate_content"
    );
    if (usage.completionTokens !== undefined) {
      this.telemetry?.onCompletionTokens?.(-usage.completionTokens);
    }
    reportProviderUsage(usage, this.telemetry, { cacheStats: true });
    const chunks: Chunk[] = [];
    const continuation = stampContinuationOrigin(this.layout.finish(), this.origin);
    if (continuation) chunks.push(deltaChunk({ continuation }));
    const mapped = mapGeminiFinishReason(this.finishReason, this.callCount);
    chunks.push({ choices: [{ index: 0, delta: {}, ...finishChoiceFields(mapped) }] });
    return chunks;
  }

  /** Normalized usage of the last chunk seen (non-streaming response). */
  usageReport(): NormalizedProviderUsage {
    return normalizeProviderUsage(this.usage, "gemini_generate_content");
  }
}

/** Non-streaming `generateContent` response → OpenAI response shape. */
export function fromGeminiResponse(
  raw: Record<string, unknown>,
  model: string,
  origin: string
): ChatCompletionResponse {
  const parser = new GeminiStreamParser(origin, undefined);
  const chunks = [...parser.feed(raw), ...parser.end()];
  let text = "";
  let reasoning = "";
  const toolCalls: ProviderToolCall[] = [];
  let continuation: ChatCompletionResponse["choices"][number]["message"]["continuation"];
  let finishReason = "stop";
  let stopReason: string | undefined;
  for (const chunk of chunks) {
    const choice = chunk.choices[0];
    const delta = choice?.delta;
    if (delta?.content) text += delta.content;
    if (delta?.reasoning_content) reasoning += delta.reasoning_content;
    for (const call of delta?.tool_calls ?? []) {
      toolCalls.push({
        id: call.id ?? "",
        type: "function",
        function: { name: call.function?.name ?? "", arguments: call.function?.arguments ?? "{}" }
      });
    }
    if (delta?.continuation) continuation = delta.continuation;
    if (choice?.finish_reason) finishReason = choice.finish_reason;
    if (typeof choice?.stop_reason === "string") stopReason = choice.stop_reason;
  }
  const usage = parser.usageReport();
  return {
    id: typeof raw.responseId === "string" ? raw.responseId : "gemini",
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
        finish_reason: finishReason,
        ...(stopReason ? { stop_reason: stopReason } : {})
      }
    ],
    ...(Object.keys(usage).length ? { usage: toOpenAiResponseUsage(usage) } : {})
  };
}
