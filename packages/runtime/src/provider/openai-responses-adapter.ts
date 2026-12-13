import {
  messageContentText,
  type ChatCompletionChunk,
  type ChatCompletionRequest,
  type ChatCompletionResponse,
  type ProviderMessage,
  type ProviderToolCall,
  type ProviderToolDefinition
} from "./openai-provider-types.js";
import {
  mapOpenAiResponsesReasoningEffort,
  resolveOpenAiResponsesHostShape,
  shouldUseOpenAiResponses,
  type OpenAiResponsesHostShape
} from "./openai-chat-wire.js";
import {
  continuationOrigin,
  replayableContinuationItems,
  type ProviderContinuation
} from "./provider-continuation.js";
import { finishChoiceFields, mapResponsesTerminal } from "./finish-reason.js";
import { normalizeProviderUsage, toOpenAiResponseUsage } from "./provider-usage.js";
import { modelWireFamilyId } from "../models/model-identity.js";
import { resolveRemoteWirePolicy } from "./remote-wire-policy.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { asScalarString } from "../utils/unknown-record.js";

export type ResponsesContentPart =
  | { type: "input_text"; text: string }
  | { type: "input_image"; image_url: string; detail?: "auto" | "low" | "high" };

export type ResponsesInputItem =
  | { type: "message"; role: "user" | "assistant"; content: string | ResponsesContentPart[] }
  | { type: "function_call"; call_id: string; name: string; arguments: string; namespace?: string }
  | { type: "function_call_output"; call_id: string; output: string }
  /** A reasoning output item replayed verbatim (id, summary, encrypted_content). */
  | { type: "reasoning"; [field: string]: unknown };

export interface OpenAiResponsesFunctionTool {
  type: "function";
  name: string;
  description?: string;
  parameters?: Record<string, unknown>;
  strict?: boolean;
}

/** Hosts that refuse bare function tools take them grouped under a named namespace. */
export interface OpenAiResponsesNamespaceTool {
  type: "namespace";
  name: string;
  description: string;
  tools: OpenAiResponsesFunctionTool[];
}

export type OpenAiResponsesTool = OpenAiResponsesFunctionTool | OpenAiResponsesNamespaceTool;

export interface OpenAiResponsesRequest {
  model: string;
  instructions?: string;
  input: ResponsesInputItem[];
  tools?: OpenAiResponsesTool[] | undefined;
  tool_choice?: "auto" | "none" | "required";
  parallel_tool_calls?: boolean;
  text?: { format: Record<string, unknown> };
  /** Responses reasoning object. `summary: "auto"` opts into user-visible thinking. */
  reasoning?: { effort?: string; summary?: "auto" | "concise" | "detailed" };
  max_output_tokens?: number;
  stream?: boolean;
  /** Do not persist the response on OpenAI; Mokun already owns history. */
  store?: boolean;
  /**
   * Stateless reasoning replay needs the encrypted item. Current OpenAI returns
   * it by default under `store:false` and still accepts this legacy include;
   * compatible hosts may not default it, so ask explicitly.
   */
  include?: string[];
  /** Prompt-cache routing key — only for hosts whose carrier is this field (see the transport). */
  prompt_cache_key?: string;
  /** Cache retention class — only for hosts whose cache policy names one. */
  prompt_cache_retention?: string;
}

export interface OpenAiResponsesRenderedRequest {
  body: OpenAiResponsesRequest;
  functionCallIds: string[];
  functionOutputIds: string[];
}

/**
 * A user turn's content for the Responses wire. Text-only turns stay a plain
 * string; a turn with images carries every part in order.
 */
function userContent(message: ProviderMessage): string | ResponsesContentPart[] {
  if (!Array.isArray(message.content)) return messageContentText(message.content);
  if (!message.content.some((part) => part.type === "image_url"))
    return messageContentText(message.content);
  return message.content.map(
    (part): ResponsesContentPart =>
      part.type === "text"
        ? { type: "input_text", text: part.text }
        : {
            type: "input_image",
            image_url: part.image_url.url,
            ...(part.image_url.detail ? { detail: part.image_url.detail } : {})
          }
  );
}

function toResponsesTools(
  tools: ProviderToolDefinition[] | undefined,
  namespace: string | undefined
): OpenAiResponsesTool[] | undefined {
  if (!tools?.length) return undefined;
  const functions = tools.map(
    (tool): OpenAiResponsesFunctionTool => ({
      type: "function",
      name: tool.function.name,
      ...(tool.function.description ? { description: tool.function.description } : {}),
      ...(tool.function.parameters ? { parameters: tool.function.parameters } : {}),
      ...(tool.function.strict !== undefined ? { strict: tool.function.strict } : {})
    })
  );
  if (!namespace) return functions;
  return [{ type: "namespace", name: namespace, description: "Mokun tools", tools: functions }];
}

function toResponsesFormat(
  responseFormat?: Record<string, unknown>
): OpenAiResponsesRequest["text"] {
  if (!responseFormat || typeof responseFormat.type !== "string") return undefined;
  if (responseFormat.type === "json_schema" && responseFormat.json_schema) {
    const schema = responseFormat.json_schema as Record<string, unknown>;
    return {
      format: {
        type: "json_schema",
        name: schema.name ?? "response",
        ...(schema.schema ? { schema: schema.schema } : {}),
        ...(schema.strict !== undefined ? { strict: schema.strict } : {})
      }
    };
  }
  if (responseFormat.type === "json_object") return { format: { type: "json_object" } };
  return undefined;
}

/** Convert the common ProviderMessage request into OpenAI Responses items. */
export function renderOpenAiResponsesRequest(
  request: ChatCompletionRequest,
  options?: { stream?: boolean; hostShape?: OpenAiResponsesHostShape; origin?: string }
): OpenAiResponsesRenderedRequest {
  const instructions: string[] = [];
  const input: ResponsesInputItem[] = [];
  const functionCallIds: string[] = [];
  const functionOutputIds: string[] = [];
  const hostShape = options?.hostShape;
  const responseTools = toResponsesTools(request.tools, hostShape?.toolNamespace);
  const responseFormat = toResponsesFormat(request.response_format);

  for (const message of request.messages) {
    if (message.role === "system") {
      const text = messageContentText(message.content);
      if (text) instructions.push(text);
      continue;
    }
    if (message.role === "user" || message.role === "assistant") {
      // Only the original encrypted items are a valid reasoning replay; a
      // summary rebuilt from display text is not (and other origins never
      // see these bytes). Output order: reasoning → message → function calls.
      const reasoningItems =
        message.role === "assistant" && options?.origin
          ? replayableContinuationItems(message, "openai-responses", options.origin)
          : undefined;
      for (const item of reasoningItems ?? []) {
        input.push({ ...item, type: "reasoning" });
      }
      const content =
        message.role === "user" ? userContent(message) : messageContentText(message.content);
      if (content.length > 0) input.push({ type: "message", role: message.role, content });
      for (const call of message.tool_calls ?? []) {
        input.push({
          type: "function_call",
          call_id: call.id,
          name: call.function.name,
          arguments: call.function.arguments,
          ...(hostShape?.toolNamespace ? { namespace: hostShape.toolNamespace } : {})
        });
        functionCallIds.push(call.id);
      }
      continue;
    }
    if (message.role === "tool") {
      if (!message.tool_call_id) {
        throw new Error("Responses request: a tool message has no tool_call_id");
      }
      input.push({
        type: "function_call_output",
        call_id: message.tool_call_id,
        output: messageContentText(message.content)
      });
      functionOutputIds.push(message.tool_call_id);
    }
  }

  const reasoning = buildResponsesReasoning(request, hostShape);
  const body: OpenAiResponsesRequest = {
    model: request.model,
    ...(hostShape?.omitStore ? {} : { store: false }),
    ...(hostShape?.omitStore || !reasoning.reasoning
      ? {}
      : { include: ["reasoning.encrypted_content"] }),
    ...(instructions.length ? { instructions: instructions.join("\n\n") } : {}),
    input,
    ...(responseTools ? { tools: responseTools } : {}),
    ...(responseTools && request.tool_choice ? { tool_choice: request.tool_choice } : {}),
    ...(responseTools && request.parallel_tool_calls !== undefined
      ? { parallel_tool_calls: request.parallel_tool_calls }
      : {}),
    ...(responseFormat ? { text: responseFormat } : {}),
    ...reasoning,
    ...(request.max_tokens ? { max_output_tokens: request.max_tokens } : {}),
    ...(request.prompt_cache_key ? { prompt_cache_key: request.prompt_cache_key } : {}),
    ...(options?.stream ? { stream: true } : {})
  };
  for (const field of hostShape?.omitFields ?? []) Reflect.deleteProperty(body, field);
  return { body, functionCallIds, functionOutputIds };
}

/** Render a `/responses` body when GPT-5 thinking must leave Chat Completions. */
export function tryRenderOpenAiResponsesTransport(
  request: ChatCompletionRequest,
  args: { stream: boolean; provider?: string; baseUrl?: string; omitFields?: readonly string[] }
): { serialized: string } | null {
  // Family rules read the model an alias (Azure deployment) stands for.
  const familyModelId = modelWireFamilyId(request.model, args.baseUrl);
  if (
    !shouldUseOpenAiResponses({
      ...(args.provider ? { provider: args.provider } : {}),
      ...(args.baseUrl ? { baseUrl: args.baseUrl } : {}),
      modelId: familyModelId,
      ...(request.enable_thinking !== undefined ? { enableThinking: request.enable_thinking } : {}),
      ...(request.reasoning_effort ? { reasoningEffort: request.reasoning_effort } : {})
    })
  ) {
    return null;
  }
  const hostShape = resolveOpenAiResponsesHostShape({
    ...(args.provider ? { provider: args.provider } : {}),
    ...(args.baseUrl ? { baseUrl: args.baseUrl } : {}),
    modelId: familyModelId
  });
  // The session cache key rides only to hosts whose carrier is this body
  // field (`resolveCacheAffinity`: OpenAI, Azure); others get the request
  // without it. OpenAI's 24 h retention rides with it.
  const policy = args.baseUrl
    ? resolveRemoteWirePolicy({
        ...(args.provider ? { provider: args.provider } : {}),
        baseUrl: args.baseUrl,
        modelId: request.model
      })
    : null;
  const carrier = policy?.cacheAffinity;
  const carriesKey = !!carrier && "body" in carrier && carrier.body === "prompt_cache_key";
  const { prompt_cache_key: promptCacheKey, ...rest } = request;
  const scopedRequest: ChatCompletionRequest =
    carriesKey && promptCacheKey ? { ...rest, prompt_cache_key: promptCacheKey } : rest;
  const rendered = renderOpenAiResponsesRequest(scopedRequest, {
    stream: args.stream,
    hostShape,
    origin: continuationOrigin(args.baseUrl, request.model)
  });
  const body = rendered.body;
  if (carriesKey && promptCacheKey && policy?.promptCacheRetention) {
    body.prompt_cache_retention = policy.promptCacheRetention;
  }
  for (const field of args.omitFields ?? []) Reflect.deleteProperty(body, field);
  return { serialized: JSON.stringify(body) };
}

/**
 * OpenAI hides raw CoT. User-visible thinking blocks only arrive when we opt
 * into `reasoning.summary`. Effort `none` still sends an explicit none so a
 * Responses caller cannot inherit GPT-5.6's medium default.
 *
 * Databricks FM API documents `reasoning.effort` as low|medium|high and 400s
 * on `store` / undocumented `summary` — omit those rather than inherit the
 * first-party OpenAI body.
 */
function buildResponsesReasoning(
  request: ChatCompletionRequest,
  hostShape?: OpenAiResponsesHostShape
): Pick<OpenAiResponsesRequest, "reasoning"> {
  const includeSummary = hostShape?.includeReasoningSummary !== false;
  const vocab = hostShape?.reasoningEffortVocab ?? "openai";
  if (request.enable_thinking === false || request.reasoning_effort === "none") {
    if (vocab === "low_medium_high") return {};
    return { reasoning: { effort: "none" } };
  }
  const effort = mapOpenAiResponsesReasoningEffort(request.reasoning_effort, vocab);
  const reasoning: { effort?: string; summary?: "auto" | "concise" | "detailed" } = {
    ...(effort ? { effort } : {}),
    ...(includeSummary ? { summary: "auto" as const } : {})
  };
  if (!reasoning.effort && !reasoning.summary) return {};
  return { reasoning };
}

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
    noteSuppressedError("openai-responses-adapter.stringifyFunctionArguments", error, "probe");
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
    const item = data.item as Record<string, unknown> | undefined;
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
