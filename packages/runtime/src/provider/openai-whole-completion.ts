/**
 * A non-streaming `ChatCompletionResponse` as the chunk shape the streaming path
 * yields: for a server that ignored `stream: true`, and for providers where
 * tool-call streaming is unreliable (see gateway `streamChatCompletion`).
 */

import type {
  ChatCompletionChunk,
  ChatCompletionResponse,
  StreamingTelemetryCallbacks
} from "./openai-provider-types.js";
import { normalizeProviderUsage, reportProviderUsage } from "./provider-usage.js";
import { promptCacheStats } from "./prompt-cache-stats.js";
import { extractReasoningText, visibleContentText } from "./reasoning-channel.js";
import { asRecord } from "../utils/unknown-record.js";

/** The payload as a non-streaming `ChatCompletionResponse`: a first choice with a `message` and no `delta`. */
export function wholeCompletion(value: unknown): ChatCompletionResponse | undefined {
  const choices = asRecord(value)?.choices;
  const first = Array.isArray(choices) ? asRecord(choices[0]) : undefined;
  return asRecord(first?.message) && !first?.delta ? (value as ChatCompletionResponse) : undefined;
}

/**
 * Non-streaming fallback for tool calls on loopback providers only (an LM Studio
 * bug — see gateway `streamChatCompletion`). Re-packages a full
 * `ChatCompletionResponse` as the same `ChatCompletionChunk` shape the
 * streaming path yields, plus any KV-cache telemetry it carries.
 */
export function buildNonStreamingToolFallbackChunks(
  response: ChatCompletionResponse,
  telemetry?: StreamingTelemetryCallbacks
): ChatCompletionChunk[] {
  if (response.usage?.completion_tokens !== undefined) {
    telemetry?.onCompletionTokens?.(-response.usage.completion_tokens);
  }
  if (response.usage) {
    reportProviderUsage(normalizeProviderUsage(response.usage, "openai_chat"), telemetry);
  }

  // Non-streaming responses carry the same usage / `timings` — the main path
  // for tool turns (nonStreamingTools defaults to true), so KV-cache telemetry
  // must be captured here as well.
  const responseCacheStats = promptCacheStats(response);
  if (responseCacheStats) telemetry?.onPromptCacheStats?.(responseCacheStats);

  const choice = response.choices[0];
  if (!choice) return [];
  const chunks = messageDeltaChunks(choice.message);

  chunks.push({
    choices: [
      {
        index: 0,
        delta: {},
        finish_reason: choice.finish_reason ?? "stop",
        ...(choice.stop_reason !== undefined ? { stop_reason: choice.stop_reason } : {})
      }
    ],
    ...(response.usage ? { usage: response.usage } : {})
  });

  return chunks;
}

/** What the message holds, as the deltas a stream would have sent, in the same order. */
function messageDeltaChunks(
  message: ChatCompletionResponse["choices"][number]["message"]
): ChatCompletionChunk[] {
  const chunks: ChatCompletionChunk[] = [];

  // Emit reasoning/thinking first so the UI shows the thought process
  // and the orchestrator's spawn-intent detection can read it.
  // Different providers use different field names — check all variants.
  // `reasoning_details` rides along verbatim so the continuation collector
  // sees the same fields on this path as on a streamed response.
  const reasoningText = extractReasoningText(message);
  const reasoningDetails = (message as { reasoning_details?: unknown }).reasoning_details;
  if (reasoningText || Array.isArray(reasoningDetails)) {
    chunks.push({
      choices: [
        {
          index: 0,
          delta: {
            ...(reasoningText ? { reasoning_content: reasoningText } : {}),
            ...(Array.isArray(reasoningDetails) ? { reasoning_details: reasoningDetails } : {})
          },
          finish_reason: null
        }
      ]
    });
  }

  const mainContent = visibleContentText(message.content);
  if (mainContent) {
    chunks.push({ choices: [{ index: 0, delta: { content: mainContent }, finish_reason: null }] });
  }

  if (message.continuation?.length) {
    chunks.push({
      choices: [{ index: 0, delta: { continuation: message.continuation }, finish_reason: null }]
    });
  }

  if (message.tool_calls?.length) {
    chunks.push({
      choices: [
        {
          index: 0,
          delta: {
            tool_calls: message.tool_calls.map((tc, idx) => {
              const extra = (tc as { extra_content?: Record<string, unknown> }).extra_content;
              return {
                index: idx,
                id: tc.id,
                function: { name: tc.function.name, arguments: tc.function.arguments },
                ...(extra ? { extra_content: extra } : {})
              };
            })
          },
          finish_reason: null
        }
      ]
    });
  }

  return chunks;
}
