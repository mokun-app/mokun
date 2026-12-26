/**
 * Provider request-payload construction for the OpenAI-compatible gateway:
 * the wire-shaping logic (loopback vs. hosted stripping, reasoning-control
 * gating, strict tool schemas). Layout validation lives in
 * `openai-request-validate.ts`, size accounting in `openai-request-breakdown.ts`.
 */

import { resolveServingModelRuntimeProfile } from "../models/model-runtime-profile.js";
import {
  capabilityIdentityFromDescriptor,
  getServingModelDescriptor,
  servedReasoningCapability,
  servingDeclaresReasoningEffort
} from "../models/serving-model-registry.js";
import {
  buildProviderReasoningExtensions,
  shouldSendReasoningControls
} from "../models/open-model-family-policy.js";
import { toWireToolDefinitions } from "./strict-tools.js";
import {
  applyHostedChatWire,
  resolveRemoteWirePolicy,
  type HostedReasoningEffort
} from "./remote-wire-policy.js";
import {
  applyWireParameterMappings,
  coerceWireToolChoice,
  renameWireFields
} from "./wire-policy-application.js";
import { getLearnedWireRenames } from "./wire-support-evidence.js";
import { toolGrammarRung } from "./tool-grammar-evidence.js";
import { applyHostCacheAndRouting } from "./host-cache-policy.js";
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

type RemoteWirePolicy = NonNullable<ReturnType<typeof resolveRemoteWirePolicy>>;

/** Strips local-only fields and applies the hosted chat wire; returns the reasoning effort to send. */
function applyHostedPayloadFields(
  payload: Record<string, unknown>,
  remoteWire: RemoteWirePolicy,
  args: {
    provider?: string;
    baseUrl: string;
    familyModelId: string;
    reasoningEffort?: NonNullable<ChatCompletionRequest["reasoning_effort"]>;
    enableThinking: boolean;
    maySendReasoningControls: boolean;
    thinkingBudget: number | undefined;
  }
): HostedReasoningEffort | undefined {
  delete payload.top_k;
  delete payload.min_p;
  // Provider support is inconsistent outside llama.cpp / LM Studio and a
  // rejected seed must never break a remote chat request.
  delete payload.seed;
  const wireReasoningEffort = applyHostedChatWire({
    payload,
    ...(args.provider ? { provider: args.provider } : {}),
    baseUrl: args.baseUrl,
    modelId: args.familyModelId,
    hostPolicy: remoteWire,
    ...(args.reasoningEffort ? { reasoningEffort: args.reasoningEffort } : {}),
    enableThinking: args.enableThinking,
    maySendReasoningControls: args.maySendReasoningControls
  });
  if (
    remoteWire.acceptedTopLevelFields.includes("thinking_budget") &&
    typeof args.thinkingBudget === "number" &&
    args.thinkingBudget > 0 &&
    (payload.enable_thinking !== undefined || remoteWire.forwardEnableThinking)
  ) {
    payload.thinking_budget = args.thinkingBudget;
  }
  return wireReasoningEffort;
}

/**
 * The `reasoning_effort` a loopback server gets: the requested level as the
 * model profile allows it, or as the server itself declares it for the model.
 * A request without a level that turns thinking off names the server's
 * declared off level: a template whose family has no switch here reads no
 * `enable_thinking`, and without a level it thinks at its default. A
 * template plan sends its level as template kwargs instead, so the top-level
 * field cannot carry a value the template rejects.
 */
function loopbackReasoningEffort(args: {
  endpointUrl: string;
  modelId: string;
  requested: ChatCompletionRequest["reasoning_effort"];
  enableThinking: boolean;
  maySendReasoningControls: boolean;
  templatePlan: boolean;
}): ChatCompletionRequest["reasoning_effort"] {
  if (args.templatePlan) return undefined;
  const declares = (effort: string) =>
    servingDeclaresReasoningEffort(args.endpointUrl, args.modelId, effort);
  const effort = args.requested ?? (!args.enableThinking && declares("none") ? "none" : undefined);
  if (!effort) return undefined;
  return args.maySendReasoningControls ||
    effort === "none" ||
    effort === "minimal" ||
    declares(effort)
    ? effort
    : undefined;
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

function applyWireToolChoice(
  payload: Pick<ChatCompletionRequest, "tool_choice">,
  remoteWire: RemoteWirePolicy | null,
  enableThinking: boolean
): void {
  const coercedToolChoice = coerceWireToolChoice(payload.tool_choice, remoteWire, {
    enableThinking
  });
  if (coercedToolChoice === undefined) {
    delete payload.tool_choice;
  } else {
    payload.tool_choice = coercedToolChoice;
  }
}

// Local-only extensions (llama.cpp / LM Studio chat-template kwargs,
// thinking_budget). Hosted APIs reject unknown body fields with HTTP 400
// while still serving /models, so the UI looks fine until the first chat.
function loopbackReasoningFields(args: {
  endpointUrl: string;
  modelId: string;
  modelProfile: ReturnType<typeof resolveServingModelRuntimeProfile>;
  requested: ChatCompletionRequest["reasoning_effort"];
  enableThinking: boolean;
  maySendReasoningControls: boolean;
  thinkingBudget: number | undefined;
}) {
  const served = servedReasoningCapability(args.endpointUrl, args.modelId);
  const extensions = buildProviderReasoningExtensions({
    modelId: args.modelId,
    modelProfile: args.modelProfile,
    enableThinking: args.enableThinking,
    ...(args.maySendReasoningControls && args.thinkingBudget
      ? { thinkingBudget: args.thinkingBudget }
      : {}),
    ...(args.requested ? { reasoningEffort: args.requested } : {}),
    ...(served ? { served } : {})
  });
  const reasoningEffort = loopbackReasoningEffort({
    endpointUrl: args.endpointUrl,
    modelId: args.modelId,
    requested: args.requested,
    enableThinking: args.enableThinking,
    maySendReasoningControls: args.maySendReasoningControls,
    templatePlan: served?.templateKwargs !== undefined
  });
  return { extensions, reasoningEffort };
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
  if (remoteWire) {
    applyWireParameterMappings(payload, remoteWire);
    payload.messages = applyToolCallContinuationFallback(
      payload.messages,
      remoteWire.toolCallContinuationFallback
    );
  }
  const enableThinking = _enableThinking !== false;
  applyWireToolChoice(payload, remoteWire, enableThinking);

  let wireReasoningEffort: HostedReasoningEffort | undefined;
  if (!remoteWire?.acceptedTopLevelFields.includes("prompt_cache_key")) {
    delete payload.prompt_cache_key;
  }
  if (remoteWire) {
    applyHostCacheAndRouting(payload, remoteWire, {
      familyModelId,
      ...(target.routing ? { routing: target.routing } : {})
    });
  }
  if (remoteWire) {
    wireReasoningEffort = applyHostedPayloadFields(payload, remoteWire, {
      ...(target.provider ? { provider: target.provider } : {}),
      baseUrl: target.baseUrl,
      familyModelId,
      ...(reasoning_effort ? { reasoningEffort: reasoning_effort } : {}),
      enableThinking,
      maySendReasoningControls,
      thinkingBudget: thinking_budget
    });
  }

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
  const providerExtensions = loopback?.extensions ?? {};
  const sentReasoningEffort = loopback ? loopback.reasoningEffort : wireReasoningEffort;

  const result: ProviderPayload = {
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
    ...providerExtensions
  };
  for (const field of target.omitFields ?? []) delete result[field as keyof ProviderPayload];
  renameWireFields(result, getLearnedWireRenames(wireRequest.model, servingIdentity));
  return result;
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
