/** The fields of a request payload that only a hosted route shapes. */

import { applyHostCacheAndRouting } from "./host-cache-policy.js";
import type { ChatCompletionRequest } from "./openai-provider-types.js";
import type { ProviderPayloadTarget } from "./openai-request-build.js";
import { applyHostedChatWire, type HostedReasoningEffort } from "./hosted-chat-wire.js";
import type { RemoteWirePolicy } from "./remote-wire-policy.js";

/** Cache and routing fields of a hosted route, then its chat wire; returns the effort to send. */
export function applyHostedRoute(
  payload: Record<string, unknown>,
  remoteWire: RemoteWirePolicy,
  args: {
    target: ProviderPayloadTarget;
    familyModelId: string;
    reasoningEffort?: NonNullable<ChatCompletionRequest["reasoning_effort"]>;
    enableThinking: boolean;
    maySendReasoningControls: boolean;
    thinkingBudget: number | undefined;
  }
): HostedReasoningEffort | undefined {
  const { target, familyModelId } = args;
  applyHostCacheAndRouting(payload, remoteWire, {
    familyModelId,
    ...(target.routing ? { routing: target.routing } : {})
  });
  return applyHostedPayloadFields(payload, remoteWire, {
    ...(target.provider ? { provider: target.provider } : {}),
    baseUrl: target.baseUrl,
    familyModelId,
    ...(args.reasoningEffort ? { reasoningEffort: args.reasoningEffort } : {}),
    enableThinking: args.enableThinking,
    maySendReasoningControls: args.maySendReasoningControls,
    thinkingBudget: args.thinkingBudget
  });
}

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
