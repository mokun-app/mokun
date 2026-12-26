/**
 * OpenAI Responses response side: a whole output envelope or its SSE events, as
 * the Chat Completions shapes the orchestrator consumes.
 */
import type {
  ChatCompletionChunk,
  ChatCompletionResponse,
  ProviderToolCall
} from "./openai-provider-types.js";
import type { ProviderContinuation } from "./provider-continuation.js";
import { finishChoiceFields, mapResponsesTerminal } from "./finish-reason.js";
import { normalizeProviderUsage, toOpenAiResponseUsage } from "./provider-usage.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { asScalarString } from "../utils/unknown-record.js";

/** Convert a Responses output envelope back into the common response shape. */
export function parseOpenAiResponsesResponse(
  raw: Record<string, unknown>,
  model: string
): ChatCompletionResponse {
  const output = Array.isArray(raw.output) ? raw.output : [];
  let content = "";
  let reasoningContent = "";
  const reasoningItems: Record<string, unknown>[] = [];
  const toolCalls: ProviderToolCall[] = [];
  for (const item of output) {
    if (!item || typeof item !== "object") continue;
    const value = item as Record<string, unknown>;
    if (value.type === "reasoning") {
      reasoningContent += extractReasoningSummary(value);
      if (isReplayableReasoningItem(value)) reasoningItems.push(value);
      continue;
    }
    if (value.type === "message") {
      const parts = Array.isArray(value.content) ? value.content : [];
      for (const part of parts) {
        if (
          part &&
          typeof part === "object" &&
          (part as Record<string, unknown>).type === "output_text"
        ) {
          content += asScalarString((part as Record<string, unknown>).text);
        }
        if (
          part &&
          typeof part === "object" &&
          (part as Record<string, unknown>).type === "refusal"
        ) {
          content += asScalarString((part as Record<string, unknown>).refusal);
        }
      }
    }
    if (value.type === "function_call") {
      toolCalls.push({
        id: asScalarString(value.call_id ?? value.id),
        type: "function",
        function: {
          name: asScalarString(value.name),
          arguments: value.arguments == null ? "{}" : stringifyFunctionArguments(value.arguments)
        }
      });
    }
  }
  const finish = mapResponsesTerminal(
    raw.status === "incomplete",
    raw.incomplete_details,
    toolCalls.length > 0
  );
  return {
    id: asScalarString(raw.id, "responses"),
    model,
    choices: [
      {
        index: 0,
        message: {
          role: "assistant",
          content: content || null,
          ...(reasoningContent ? { reasoning_content: reasoningContent } : {}),
          ...(reasoningItems.length
            ? { continuation: [responsesContinuation(reasoningItems)] }
            : {}),
          ...(toolCalls.length ? { tool_calls: toolCalls } : {})
        },
        ...finishChoiceFields(finish)
      }
    ],
    ...(raw.usage
      ? { usage: toOpenAiResponseUsage(normalizeProviderUsage(raw.usage, "openai_responses")) }
      : {})
  };
}

/**
 * Under `store:false` an item without its ciphertext is only an id the server
 * does not hold — replaying it fails instead of helping.
 */
function isReplayableReasoningItem(item: Record<string, unknown>): boolean {
  return typeof item.encrypted_content === "string" && item.encrypted_content.length > 0;
}

/** Origin is stamped by the gateway that received the items. */
function responsesContinuation(items: Record<string, unknown>[]): ProviderContinuation {
  return { wire: "openai-responses", origin: "", items };
}

function extractReasoningSummary(item: Record<string, unknown>): string {
  const summary = item.summary;
  if (typeof summary === "string") return summary;
  if (!Array.isArray(summary)) return "";
  return summary
    .map((part) => {
      if (!part || typeof part !== "object") return "";
      const text = (part as Record<string, unknown>).text;
      return typeof text === "string" ? text : "";
    })
    .filter(Boolean)
    .join("\n");
}

export type OpenAiResponsesStreamState = {
  toolIndexes: Map<string, number>;
  nextToolIndex: number;
  /** Bytes of argument JSON already streamed per call_id — skip duplicate done payloads. */
  toolArgChars: Map<string, number>;
  /** Output item id (`fc_…`) → call id: argument events name the item, not the call. */
  itemCallIds: Map<string, string>;
};

export function createOpenAiResponsesStreamState(): OpenAiResponsesStreamState {
  return {
    toolIndexes: new Map(),
    nextToolIndex: 0,
    toolArgChars: new Map(),
    itemCallIds: new Map()
  };
}

function stringifyFunctionArguments(value: unknown): string {
  if (typeof value === "string") return value;
  if (value == null) return "";
  try {
    return JSON.stringify(value);
  } catch (error) {
    noteSuppressedError("openai-responses-response.stringifyFunctionArguments", error, "probe");
    return "";
  }
}

function ensureResponsesToolIndex(state: OpenAiResponsesStreamState, callId: string): number {
  const existing = state.toolIndexes.get(callId);
  if (existing !== undefined) return existing;
  const index = state.nextToolIndex++;
  state.toolIndexes.set(callId, index);
  return index;
}

/** The call an argument event belongs to: its `call_id`, else the call its `item_id` announced. */
function responsesArgumentCallId(
  state: OpenAiResponsesStreamState,
  data: Record<string, unknown>
): string {
  if (typeof data.call_id === "string" && data.call_id) return data.call_id;
  const itemId = typeof data.item_id === "string" ? data.item_id : "";
  return state.itemCallIds.get(itemId) ?? itemId;
}

function noteResponsesToolArgs(
  state: OpenAiResponsesStreamState,
  callId: string,
  fragment: string
): void {
  if (!fragment) return;
  state.toolArgChars.set(callId, (state.toolArgChars.get(callId) ?? 0) + fragment.length);
}

function responsesFunctionCallChunk(args: {
  index: number;
  id?: string;
  name?: string;
  arguments?: string;
}): ChatCompletionChunk {
  return {
    choices: [
      {
        index: 0,
        delta: {
          tool_calls: [
            {
              index: args.index,
              ...(args.id ? { id: args.id } : {}),
              function: {
                ...(args.name ? { name: args.name } : {}),
                ...(args.arguments !== undefined ? { arguments: args.arguments } : {})
              }
            }
          ]
        },
        finish_reason: null
      }
    ]
  };
}

/** An output item as it is announced or completed: a reasoning item or a function call. */
function outputItemChunk(
  type: "response.output_item.added" | "response.output_item.done",
  item: Record<string, unknown> | undefined,
  state: OpenAiResponsesStreamState
): ChatCompletionChunk | undefined {
  // `output_item.done` carries the reasoning item's final encrypted content.
  if (type === "response.output_item.done" && item?.type === "reasoning") {
    if (!isReplayableReasoningItem(item)) return undefined;
    return {
      choices: [
        {
          index: 0,
          delta: { continuation: [responsesContinuation([item])] },
          finish_reason: null
        }
      ]
    };
  }
  if (item?.type !== "function_call") return undefined;
  const callId = asScalarString(item.call_id ?? item.id);
  if (typeof item.id === "string" && item.id && callId) state.itemCallIds.set(item.id, callId);
  const index = ensureResponsesToolIndex(state, callId);
  const args = stringifyFunctionArguments(item.arguments);
  const alreadyStreamed = (state.toolArgChars.get(callId) ?? 0) > 0;
  if (type === "response.output_item.done" && alreadyStreamed) return undefined;
  if (!alreadyStreamed && args) noteResponsesToolArgs(state, callId, args);
  return responsesFunctionCallChunk({
    index,
    id: callId,
    name: asScalarString(item.name),
    arguments: alreadyStreamed ? "" : args
  });
}

/**
 * Map one Responses SSE event onto the Chat Completions chunk shape the
 * orchestrator already consumes. Returns undefined for events with no
 * user-visible delta (created, in_progress, …).
 *
 * Aggregators (EdenAI, Databricks FM API) often omit `function_call_arguments.delta`
 * and only send the completed item on `output_item.done` / `arguments.done`.
 * First-party OpenAI streams deltas; `toolArgChars` prevents duplicating those.
 */
export function mapOpenAiResponsesSseEvent(
  type: string,
  data: Record<string, unknown>,
  state: OpenAiResponsesStreamState
): ChatCompletionChunk | undefined {
  if (type === "response.output_text.delta") {
    const delta = typeof data.delta === "string" ? data.delta : "";
    if (!delta) return undefined;
    return { choices: [{ index: 0, delta: { content: delta }, finish_reason: null }] };
  }
  if (
    type === "response.reasoning_summary_text.delta" ||
    type === "response.reasoning_text.delta"
  ) {
    const delta = typeof data.delta === "string" ? data.delta : "";
    if (!delta) return undefined;
    return {
      choices: [{ index: 0, delta: { reasoning_content: delta }, finish_reason: null }]
    };
  }
  if (type === "response.output_item.added" || type === "response.output_item.done") {
    return outputItemChunk(type, data.item as Record<string, unknown> | undefined, state);
  }
  if (type === "response.function_call_arguments.delta") {
    const callId = responsesArgumentCallId(state, data);
    if (!callId) return undefined;
    const index = ensureResponsesToolIndex(state, callId);
    const fragment = asScalarString(data.delta);
    noteResponsesToolArgs(state, callId, fragment);
    return responsesFunctionCallChunk({ index, arguments: fragment });
  }
  if (type === "response.function_call_arguments.done") {
    const callId = responsesArgumentCallId(state, data);
    if (!callId || (state.toolArgChars.get(callId) ?? 0) > 0) return undefined;
    const index = ensureResponsesToolIndex(state, callId);
    const args = stringifyFunctionArguments(data.arguments);
    if (!args) return undefined;
    noteResponsesToolArgs(state, callId, args);
    return responsesFunctionCallChunk({ index, arguments: args });
  }
  if (type === "response.refusal.delta") {
    const delta = typeof data.delta === "string" ? data.delta : "";
    if (!delta) return undefined;
    return { choices: [{ index: 0, delta: { content: delta }, finish_reason: null }] };
  }
  if (type === "response.completed") {
    const mapped = mapResponsesTerminal(false, undefined, state.nextToolIndex > 0);
    return { choices: [{ index: 0, delta: {}, ...finishChoiceFields(mapped) }] };
  }
  // A capped / filtered response is still a terminal event (the stream's
  // end-of-body contract needs one); it maps to the Chat Completions reasons.
  if (type === "response.incomplete") {
    const response = data.response as Record<string, unknown> | undefined;
    const details = response?.incomplete_details as Record<string, unknown> | undefined;
    const mapped = mapResponsesTerminal(true, details, state.nextToolIndex > 0);
    return { choices: [{ index: 0, delta: {}, ...finishChoiceFields(mapped) }] };
  }
  return undefined;
}
