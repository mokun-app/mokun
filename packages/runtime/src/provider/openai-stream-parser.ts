/**
 * Streaming-response parsing for the OpenAI-compatible gateway. Split out of
 * `openai-compatible-gateway.ts`:
 *  - `SseEventStream` (defined in `sse-event-stream.ts`, re-exported here)
 *    tokenizes a raw SSE byte stream into `{eventType, payload}` events (plain
 *    `data:` lines and `event:`-tagged Responses events).
 *  - `parseSseEventToChunks` normalizes one SSE event (telemetry or chunk) into
 *    zero or more `ChatCompletionChunk`s, firing telemetry callbacks in the process.
 */

import type { ChatCompletionChunk, StreamingTelemetryCallbacks } from "./openai-provider-types.js";
import {
  createOpenAiResponsesStreamState,
  mapOpenAiResponsesSseEvent,
  type OpenAiResponsesStreamState
} from "./openai-responses-response.js";
import { ProviderNetworkError, ProviderStreamError } from "./openai-error-mapping.js";
import { normalizeProviderUsage, reportProviderUsage } from "./provider-usage.js";
import {
  flushStreamCacheStats,
  noteStreamCacheStats,
  type PromptCacheStreamState
} from "./prompt-cache-stats.js";
import { foldChunkReasoningAliases } from "./reasoning-channel.js";
import { buildNonStreamingToolFallbackChunks, wholeCompletion } from "./openai-whole-completion.js";

import type { SseEventStream } from "./sse-event-stream.js";
import { asRecord } from "../utils/unknown-record.js";

/** Promote provider error envelopes before the chunk parser's tolerant fallback. */
function providerErrorFromSseEvent(
  eventType: string,
  eventData: unknown,
  rawPayload: string,
  wholeBody: boolean
): Error | undefined {
  if (!eventData || typeof eventData !== "object" || Array.isArray(eventData)) {
    if (eventType !== "error") return undefined;
    const message = typeof eventData === "string" ? eventData : rawPayload.trim();
    return new ProviderStreamError(message || "Provider stream returned an error");
  }
  const data = eventData as Record<string, unknown>;
  const type = eventType || (typeof data.type === "string" ? data.type : "");
  const isResponsesFailure = type === "response.failed";
  const hasError = data.error != null;
  const isErrorEvent = type === "error";
  if (!isResponsesFailure && !hasError && !isErrorEvent) return undefined;

  // Responses nests the failure under `response.error`; its flat `error` event
  // carries code and message at the top level.
  const response = asRecord(data.response);
  const nested = data.error ?? response?.error;
  const errorObject = asRecord(nested) ?? (isErrorEvent ? data : undefined);
  const message =
    (typeof nested === "string" ? nested : undefined) ??
    (typeof errorObject?.message === "string" ? errorObject.message : undefined) ??
    (typeof errorObject?.msg === "string" ? errorObject.msg : undefined) ??
    (typeof errorObject?.detail === "string" ? errorObject.detail : undefined) ??
    (typeof data.message === "string" ? data.message : undefined) ??
    (isResponsesFailure ? "OpenAI Responses failed" : "Provider stream returned an error");
  return new ProviderStreamError(message, errorObject, wholeBody);
}

/** State threaded through `parseSseEventToChunks` across the lifetime of one stream. */
export interface SseParseState extends PromptCacheStreamState {
  firstTokenReported: boolean;
  totalCompletionTokens: number;
  openAiResponses: OpenAiResponsesStreamState;
  /** The body is one JSON object: an error in it answers the request, no stream broke off. */
  wholeBody: boolean;
  /** A terminal event arrived: a choice `finish_reason`, `response.completed` or llama.cpp's `stop`. */
  terminal: boolean;
}

/** Reports time-to-first-token once, on the first delta that carries output. */
function reportFirstToken(
  state: SseParseState,
  telemetry: StreamingTelemetryCallbacks | undefined,
  delta: { content?: unknown; reasoning_content?: unknown; tool_calls?: unknown[] } | undefined
): void {
  if (state.firstTokenReported) return;
  const carriesOutput = !!(delta?.content || delta?.reasoning_content || delta?.tool_calls?.length);
  if (!carriesOutput) return;
  state.firstTokenReported = true;
  telemetry?.onFirstToken?.(Date.now());
}

export function createSseParseState(): SseParseState {
  return {
    firstTokenReported: false,
    totalCompletionTokens: 0,
    openAiResponses: createOpenAiResponsesStreamState(),
    wholeBody: false,
    terminal: false
  };
}

/**
 * The payload's JSON, parsed once for the error check, the telemetry pass and
 * the chunk pass. The passes only read it, and a pass that builds a chunk from
 * it marks the event as telemetry, so the chunk pass never sees a changed value.
 * `known` is the value the SSE tokenizer already parsed. A non-JSON payload can
 * still be a valid provider event or chunk, so only a `SyntaxError` is kept.
 */
function parseSsePayload(payload: string, known: unknown): { value: unknown; error?: SyntaxError } {
  if (known !== undefined) return { value: known };
  try {
    return { value: JSON.parse(payload) };
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return { value: undefined, error };
  }
}

/** Map one `response.*` event (OpenAI Responses) onto the stream state and its telemetry. */
function parseResponsesEvent(
  responsesType: string,
  eventData: Record<string, unknown>,
  state: SseParseState,
  telemetry: StreamingTelemetryCallbacks | undefined,
  chunks: ChatCompletionChunk[]
): void {
  if (responsesType === "response.completed" || responsesType === "response.incomplete") {
    const usage = asRecord(eventData.response)?.usage;
    if (usage)
      reportProviderUsage(normalizeProviderUsage(usage, "openai_responses"), telemetry, {
        cacheStats: true
      });
  }
  const responsesChunk = mapOpenAiResponsesSseEvent(
    responsesType,
    eventData,
    state.openAiResponses
  );
  if (!responsesChunk) return;
  const delta = responsesChunk.choices[0]?.delta;
  reportFirstToken(state, telemetry, delta);
  if (delta?.content || delta?.reasoning_content) {
    telemetry?.onCompletionTokens?.(1);
  }
  chunks.push(responsesChunk);
}

/** The prompt-processing progress / done events; true: one matched. */
function parseLmStudioTelemetry(
  eventType: string,
  eventData: Record<string, unknown>,
  telemetry: StreamingTelemetryCallbacks | undefined
): boolean {
  const progress = typeof eventData.progress === "number" ? eventData.progress : undefined;
  const isProgressEvent =
    eventType === "prompt_processing.progress" || (progress !== undefined && !eventData.choices);
  const isDoneEvent =
    eventType === "prompt_processing.end" || (eventData.done === true && !eventData.choices);

  if (isProgressEvent) {
    if (progress !== undefined) telemetry?.onPromptProgress?.(progress);
    return true;
  }
  if (isDoneEvent) {
    telemetry?.onPromptDone?.();
    return true;
  }
  return false;
}

/** Reading that takes less is over before a reader would see its progress.
 * @provenance design */
const SHORT_READING_MS = 1_000;

/** How far llama.cpp has read the part of the prompt it did not know yet; its chunk carries nothing else. */
function parseLlamaCppProgress(
  eventData: Record<string, unknown>,
  telemetry: StreamingTelemetryCallbacks | undefined
): boolean {
  const progress = asRecord(eventData.prompt_progress);
  if (!progress) return false;
  const { total, cache, processed, time_ms: elapsed } = progress;
  if (typeof total !== "number" || typeof processed !== "number") return true;
  const known = typeof cache === "number" ? cache : 0;
  if (typeof elapsed === "number" && elapsed >= SHORT_READING_MS && total > known) {
    telemetry?.onPromptProgress?.(Math.min(1, Math.max(0, (processed - known) / (total - known))));
  }
  return true;
}

/** The telemetry pass of one event: Responses events, prompt progress; true when the event was one. */
function parseTelemetryEvent(
  eventType: string,
  parsedEvent: unknown,
  state: SseParseState,
  telemetry: StreamingTelemetryCallbacks | undefined,
  chunks: ChatCompletionChunk[]
): boolean {
  const eventData = asRecord(parsedEvent) ?? {};
  const responsesType = eventType.startsWith("response.")
    ? eventType
    : typeof eventData.type === "string" && eventData.type.startsWith("response.")
      ? eventData.type
      : "";
  if (responsesType) {
    parseResponsesEvent(responsesType, eventData, state, telemetry, chunks);
    return true;
  }
  return (
    parseLlamaCppProgress(eventData, telemetry) ||
    parseLmStudioTelemetry(eventType, eventData, telemetry)
  );
}

/** The standard-chunk pass of one event: usage, first token and live token counts around the chunk. */
function parseCompletionChunk(
  parsedValue: unknown,
  state: SseParseState,
  telemetry: StreamingTelemetryCallbacks | undefined,
  chunks: ChatCompletionChunk[]
): void {
  const chunk = foldChunkReasoningAliases(parsedValue as ChatCompletionChunk);

  // Surfaced so the UI can show cache hit % (and the KV-thrash advisory can
  // fire on any stack): once per request, the OpenAI-standard usage first.
  noteStreamCacheStats(chunk, state, telemetry);

  // Only process if it looks like a real completion chunk.
  if (!chunk.choices && !chunk.usage) return;
  // Track completion tokens from usage field (stream_options.include_usage).
  if (chunk.usage?.completion_tokens !== undefined) {
    const newTotal = chunk.usage.completion_tokens;
    if (newTotal > state.totalCompletionTokens) {
      state.totalCompletionTokens = newTotal;
      // Emit exact total so the UI corrects any delta-counting drift.
      telemetry?.onCompletionTokens?.(-newTotal); // negative = "set exact" signal
    }
  }
  // Prompt / cache / cost usage — available in the final usage-only chunk.
  if (chunk.usage) {
    reportProviderUsage(normalizeProviderUsage(chunk.usage, "openai_chat"), telemetry);
  }

  // Report first token from standard chunks too.
  reportFirstToken(state, telemetry, chunk.choices?.[0]?.delta);

  // Count content delta chunks as a live token approximation.
  // Each streaming chunk ≈ 1 token for display purposes.
  // The final usage chunk will correct the exact count.
  const deltaContent = chunk.choices?.[0]?.delta?.content;
  const deltaReasoning = (chunk.choices?.[0]?.delta as { reasoning_content?: string } | undefined)
    ?.reasoning_content;
  if ((deltaContent || deltaReasoning) && chunk.usage == null) {
    telemetry?.onCompletionTokens?.(1);
  }

  chunks.push(chunk);
}

/** The last event of llama.cpp's own `/completion`, which sends neither choices nor `[DONE]`. */
function isLlamaCppEnd(value: unknown): boolean {
  const event = asRecord(value);
  return event?.stop === true && !event.choices;
}

/**
 * Normalize one decoded SSE event (LM Studio telemetry/tool event, LM Studio
 * chat event, or a standard OpenAI-style chunk) into zero or more
 * `ChatCompletionChunk`s, firing the matching telemetry callbacks along the way.
 */
export function parseSseEventToChunks(
  eventType: string,
  payload: string,
  state: SseParseState,
  telemetry?: StreamingTelemetryCallbacks,
  parsedPayload?: unknown
): ChatCompletionChunk[] {
  const chunks: ChatCompletionChunk[] = [];
  let isTelemetryEvent = false;

  // Error envelopes often arrive in an HTTP-200 stream and are not completion
  // chunks. Check them before the tolerant JSON/chunk parser can ignore them.
  const parsed = parseSsePayload(payload, parsedPayload);
  const providerError = providerErrorFromSseEvent(
    eventType,
    parsed.value,
    payload,
    state.wholeBody
  );
  if (providerError) throw providerError;

  // A server that ignored `stream: true` answers with the whole completion.
  const whole = wholeCompletion(parsed.value);
  if (whole) {
    state.terminal = true;
    return buildNonStreamingToolFallbackChunks(whole, telemetry);
  }

  // Try to parse as telemetry event first (prompt progress, Responses events).
  try {
    if (parsed.error) throw parsed.error;
    isTelemetryEvent = parseTelemetryEvent(eventType, parsed.value, state, telemetry, chunks);
  } catch (error) {
    // Not valid JSON — will be handled as a chunk below. Unexpected parser
    // failures are programming/runtime errors and must stay observable.
    if (!(error instanceof SyntaxError)) throw error;
  }

  // If not a telemetry event, try to parse as ChatCompletionChunk.
  if (!isTelemetryEvent) {
    try {
      if (parsed.error) throw parsed.error;
      parseCompletionChunk(parsed.value, state, telemetry, chunks);
    } catch (error) {
      // Not valid JSON — not a chunk, ignore. Anything else is a parser or
      // telemetry failure and must stay observable.
      if (!(error instanceof SyntaxError)) throw error;
    }
  }

  if (
    isLlamaCppEnd(parsed.value) ||
    chunks.some((chunk) => chunk.choices?.some((choice) => Boolean(choice.finish_reason)))
  ) {
    state.terminal = true;
  }
  return chunks;
}

/**
 * End-of-body contract for an OpenAI-style stream. Flushes a final line sent
 * without a trailing newline, then requires a terminal signal: a choice
 * `finish_reason` (incl. `response.completed`), llama.cpp's own `stop` OR the
 * `[DONE]` sentinel — local servers send one or more. A clean EOF with neither
 * is a dropped connection, not a finished answer: committing it would keep
 * truncated text or half-streamed tool arguments. The error is a
 * `ProviderNetworkError` ("stream connection lost"), so the gateway retries it
 * before the first chunk and turn recovery owns it after partial output.
 */
export function* finishSseStream(
  stream: SseEventStream,
  trailingText: string,
  state: SseParseState,
  telemetry?: StreamingTelemetryCallbacks
): Generator<ChatCompletionChunk> {
  for (const event of stream.end(trailingText)) {
    state.wholeBody = event.wholeBody === true;
    yield* parseSseEventToChunks(event.eventType, event.payload, state, telemetry, event.json);
  }
  flushStreamCacheStats(state, telemetry);
  if (state.terminal || stream.sawDoneSentinel) return;
  throw new ProviderNetworkError(
    "Provider stream connection lost before the response finished (no finish_reason or [DONE] received)"
  );
}
