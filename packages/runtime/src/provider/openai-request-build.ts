/**
 * Provider request-payload construction for the OpenAI-compatible gateway:
 * the wire-shaping logic (loopback vs. hosted stripping, reasoning-control
 * gating, strict tool schemas). Layout validation lives in
 * `openai-request-validate.ts`, size accounting in `openai-request-breakdown.ts`.
 */

import { resolveServingModelRuntimeProfile } from "../models/model-runtime-profile.js";
import {
  capabilityIdentityFromDescriptor,
  getServingModelDescriptor
} from "../models/serving-model-registry.js";
import { shouldSendReasoningControls } from "../models/open-model-family-policy.js";
import { toWireToolDefinitions } from "./strict-tools.js";
import type { HostedReasoningEffort } from "./hosted-chat-wire.js";
import { resolveRemoteWirePolicy } from "./remote-wire-policy.js";
import { applyHostedRoute } from "./openai-request-hosted.js";
import { loopbackReasoningFields } from "./openai-request-loopback.js";
import {
  applyWireParameterMappings,
  coerceWireToolChoice,
  renameWireFields
} from "./wire-policy-application.js";
import { getLearnedWireRenames } from "./wire-support-evidence.js";
import { toolGrammarRung } from "./tool-grammar-evidence.js";
import { renderStrictLocalMessageSequence } from "./history-message-sanitizer.js";
import { modelWireFamilyId } from "../models/model-identity.js";
import {
  applyToolCallContinuationFallback,
  continuationOrigin,
  renderChatContinuation
} from "./provider-continuation.js";
import type {
  ChatCompletionRequest,
  ProviderMessage,
  ProviderSystemPlacement,
  ProviderToolDefinition
} from "./openai-provider-types.js";
import {
  buildComponentBreakdown,
  type ProviderRequestComponentBreakdown
} from "./openai-request-breakdown.js";

export type {
  ProviderRequestLayoutDiagnostic,
  ProviderSystemPlacement
} from "./openai-provider-types.js";

/** Minimal gateway identity needed to shape a provider payload. */
export interface ProviderPayloadTarget {
  provider?: string;
  baseUrl: string;
  systemPlacement?: ProviderSystemPlacement;
  omitFields?: readonly string[];
  /** Hosted router's upstream routing object (OpenRouter `provider`), when the host accepts it. */
  routing?: Readonly<Record<string, unknown>>;
}

type RemoteWirePolicy = NonNullable<ReturnType<typeof resolveRemoteWirePolicy>>;

export interface RenderedProviderRequest {
  body: ProviderPayload;
  serialized: string;
  components: ProviderRequestComponentBreakdown;
}

export type ProviderPayload = Omit<
  ChatCompletionRequest,
  "enable_thinking" | "reasoning_effort" | "thinking_budget"
> & {
  stream?: boolean;
  stream_options?: { include_usage: boolean };
  cache_prompt?: boolean;
  return_progress?: boolean;
  chat_template_kwargs?: Record<string, unknown>;
  thinking_budget?: number;
  /** Dashscope / Aliyun-family Qwen routes — aggregators only when the model is Qwen. */
  enable_thinking?: boolean;
};

/** Build the exact wire body used for transport-pressure accounting. */
export function renderProviderBudgetRequest(args: {
  model: string;
  messages: ProviderMessage[];
  toolSpecs?: ProviderToolDefinition[];
  enableThinking: boolean;
  reasoningEffort?: ChatCompletionRequest["reasoning_effort"];
  thinkingBudget?: number;
  maxTokens?: number;
  target: ProviderPayloadTarget;
}): RenderedProviderRequest {
  return renderProviderRequest(
    {
      model: args.model,
      messages: args.messages,
      ...(args.toolSpecs?.length ? { tools: args.toolSpecs, tool_choice: "auto" as const } : {}),
      enable_thinking: args.enableThinking,
      ...(args.reasoningEffort ? { reasoning_effort: args.reasoningEffort } : {}),
      ...(args.thinkingBudget ? { thinking_budget: args.thinkingBudget } : {}),
      ...(args.maxTokens ? { max_tokens: args.maxTokens } : {})
    },
    true,
    args.target
  );
}

/** The request with its messages as this target takes them. */
function toTargetWireRequest(
  request: ChatCompletionRequest,
  target: ProviderPayloadTarget
): ChatCompletionRequest {
  const wireMessages =
    target.systemPlacement === "leading_only"
      ? renderStrictLocalMessageSequence(request.messages)
      : request.messages;
  // Native continuation rides back only to the endpoint + model that minted it;
  // the internal field itself never reaches any wire.
  const origin = continuationOrigin(target.baseUrl, request.model);
  return {
    ...request,
    messages: wireMessages.map((message) => renderChatContinuation(message, origin))
  } as ChatCompletionRequest;
}

/** What the resolved policy (or its absence) does to the fields every route has. */
function applyPolicyFields(
  payload: Omit<ChatCompletionRequest, "enable_thinking" | "reasoning_effort" | "thinking_budget">,
  remoteWire: RemoteWirePolicy | null,
  enableThinking: boolean
): void {
  if (remoteWire) {
    applyWireParameterMappings(payload as Record<string, unknown>, remoteWire);
    payload.messages = applyToolCallContinuationFallback(
      payload.messages,
      remoteWire.toolCallContinuationFallback
    );
  }
  const coercedToolChoice = coerceWireToolChoice(payload.tool_choice, remoteWire, {
    enableThinking
  });
  if (coercedToolChoice === undefined) {
    delete payload.tool_choice;
  } else {
    payload.tool_choice = coercedToolChoice;
  }
  if (!remoteWire?.acceptedTopLevelFields.includes("prompt_cache_key")) {
    delete payload.prompt_cache_key;
  }
}

/** The shaped payload with the stream, reasoning and local-server fields, in wire order. */
function assembleWireBody(
  payload: Omit<ProviderPayload, "stream">,
  args: {
    stream: boolean;
    /** Null: a loopback server. */
    remoteWire: RemoteWirePolicy | null;
    sentReasoningEffort: ChatCompletionRequest["reasoning_effort"] | HostedReasoningEffort;
    providerExtensions: Partial<ProviderPayload>;
    omitFields: readonly string[] | undefined;
    /** Spellings this serving identity demanded. */
    renames: Readonly<Record<string, string>>;
  }
): ProviderPayload {
  const { stream, remoteWire, sentReasoningEffort } = args;
  const isLoopback = remoteWire === null;
  const body: ProviderPayload = {
    ...payload,
    ...(stream
      ? {
          stream: true,
          ...((isLoopback || remoteWire.allowStreamOptions) && {
            stream_options: { include_usage: true }
          })
        }
      : {}),
    ...(sentReasoningEffort ? { reasoning_effort: sentReasoningEffort } : {}),
    // Prompt caching is a llama.cpp / LM Studio extension.
    ...(isLoopback ? { cache_prompt: true } : {}),
    // llama.cpp says how far it has read a long prompt.
    ...(isLoopback && stream ? { return_progress: true } : {}),
    ...args.providerExtensions
  };
  for (const field of args.omitFields ?? []) delete body[field as keyof ProviderPayload];
  renameWireFields(body, args.renames);
  return body;
}

/** Shape a `ChatCompletionRequest` into the exact body a specific provider expects. */
export function buildProviderPayload(
  request: ChatCompletionRequest,
  stream: boolean,
  target: ProviderPayloadTarget
): ProviderPayload {
  const wireRequest = toTargetWireRequest(request, target);
  const {
    enable_thinking: _enableThinking,
    reasoning_effort,
    thinking_budget,
    ...payload
  } = wireRequest;
  const servingIdentity = capabilityIdentityFromDescriptor(
    getServingModelDescriptor(target.baseUrl, wireRequest.model),
    {
      ...(target.provider ? { provider: target.provider } : {}),
      endpointUrl: target.baseUrl
    }
  );
  const profile = resolveServingModelRuntimeProfile(wireRequest.model, servingIdentity);
  const maySendReasoningControls = shouldSendReasoningControls(profile);
  // Family rules read the model an alias (Azure deployment) stands for.
  const familyModelId = modelWireFamilyId(wireRequest.model, target.baseUrl);
  const remoteWire = resolveRemoteWirePolicy({
    ...(target.provider ? { provider: target.provider } : {}),
    baseUrl: target.baseUrl,
    modelId: wireRequest.model
  });
  const isLoopback = remoteWire === null;
  const enableThinking = _enableThinking !== false;
  applyPolicyFields(payload, remoteWire, enableThinking);
  const wireReasoningEffort = remoteWire
    ? applyHostedRoute(payload, remoteWire, {
        target,
        familyModelId,
        ...(reasoning_effort ? { reasoningEffort: reasoning_effort } : {}),
        enableThinking,
        maySendReasoningControls,
        thinkingBudget: thinking_budget
      })
    : undefined;

  if (payload.tools?.length) {
    payload.tools = toWireToolDefinitions(payload.tools, {
      closeObjects: isLoopback,
      strict: isLoopback && !toolGrammarRung(wireRequest.model, servingIdentity)
    });
  }

  const loopback = isLoopback
    ? loopbackReasoningFields({
        endpointUrl: target.baseUrl,
        modelId: wireRequest.model,
        modelProfile: profile,
        requested: reasoning_effort,
        enableThinking,
        maySendReasoningControls,
        thinkingBudget: thinking_budget
      })
    : undefined;
  const sentReasoningEffort = loopback ? loopback.reasoningEffort : wireReasoningEffort;

  return assembleWireBody(payload, {
    stream,
    remoteWire,
    sentReasoningEffort,
    providerExtensions: loopback?.extensions ?? {},
    omitFields: target.omitFields,
    renames: getLearnedWireRenames(wireRequest.model, servingIdentity)
  });
}

/**
 * Render the exact JSON body that the OpenAI-compatible gateway submits.
 * This is also the source of wire-size accounting and pre-send validation;
 * callers must not maintain a second serializer for the same request.
 */
export function renderProviderRequest(
  request: ChatCompletionRequest,
  stream: boolean,
  target: ProviderPayloadTarget
): RenderedProviderRequest {
  const body = buildProviderPayload(request, stream, target);
  const serialized = JSON.stringify(body);
  return {
    body,
    serialized,
    components: buildComponentBreakdown(body, serialized)
  };
}
