import {
  messageContentText,
  type ChatCompletionRequest,
  type ProviderMessage,
  type ProviderToolDefinition
} from "./openai-provider-types.js";
import {
  mapOpenAiResponsesReasoningEffort,
  resolveOpenAiResponsesHostShape,
  shouldUseOpenAiResponses,
  type OpenAiResponsesHostShape
} from "./openai-chat-wire.js";
import { continuationOrigin, replayableContinuationItems } from "./provider-continuation.js";
import { modelWireFamilyId } from "../models/model-identity.js";
import { resolveRemoteWirePolicy } from "./remote-wire-policy.js";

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
  return message.content.map((part): ResponsesContentPart =>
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
  const functions = tools.map((tool): OpenAiResponsesFunctionTool => ({
    type: "function",
    name: tool.function.name,
    ...(tool.function.description ? { description: tool.function.description } : {}),
    ...(tool.function.parameters ? { parameters: tool.function.parameters } : {}),
    ...(tool.function.strict !== undefined ? { strict: tool.function.strict } : {})
  }));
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
