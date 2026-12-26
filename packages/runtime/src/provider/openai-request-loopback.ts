/** The reasoning fields of a request to a loopback server. */

import type { resolveServingModelRuntimeProfile } from "../models/model-runtime-profile.js";
import {
  servedReasoningCapability,
  servingDeclaresReasoningEffort
} from "../models/serving-model-registry.js";
import { buildProviderReasoningExtensions } from "../models/open-model-family-policy.js";
import type { ChatCompletionRequest } from "./openai-provider-types.js";

// Local-only extensions (llama.cpp / LM Studio chat-template kwargs,
// thinking_budget). Hosted APIs reject unknown body fields with HTTP 400
// while still serving /models, so the UI looks fine until the first chat.
export function loopbackReasoningFields(args: {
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
