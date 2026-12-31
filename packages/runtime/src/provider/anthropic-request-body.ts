/** The validated `/v1/messages` body of one request to one endpoint. */

import type { ChatCompletionRequest } from "./openai-compatible-gateway.js";
import type { ProviderSystemPlacement } from "./openai-provider-types.js";
import { ProviderRequestLayoutError, preparingRequest } from "./openai-error-mapping.js";
import { gatewayServingIdentity } from "./openai-gateway-wire.js";
import { validateProviderRequest } from "./openai-request-validate.js";
import {
  buildAnthropicThinking,
  resolveAnthropicThinkingContract
} from "./anthropic-thinking-wire.js";
import {
  applyPromptCaching,
  toAnthropicMessages,
  toAnthropicTools,
  type AnthropicRequest
} from "./anthropic-content-wire.js";
import { continuationOrigin } from "./provider-continuation.js";
import { resolveEffectiveSystemPlacement } from "../models/system-placement-capability.js";

export interface AnthropicEndpoint {
  baseUrl: string;
  provider: string;
}

/** A local throw before anything is sent is a request-preparation failure. */
export function prepareAnthropicBody(
  request: ChatCompletionRequest,
  stream: boolean,
  endpoint: AnthropicEndpoint
): AnthropicRequest {
  return preparingRequest(() => {
    const body = buildBody(request, stream, endpoint);
    validateBody(body, request.model, endpoint);
    return body;
  });
}

/**
 * The same request with no output (`max_tokens: 0`): the host reads the cached
 * prompt and answers at once. Every other field stays, since tools, tool choice
 * and thinking are part of what the cache is keyed on. Undefined for the forms
 * the API rejects without output: a forced tool and a fixed thinking budget.
 */
export function prepareAnthropicCacheRefresh(
  request: ChatCompletionRequest,
  endpoint: AnthropicEndpoint
): AnthropicRequest | undefined {
  const body = prepareAnthropicBody(request, false, endpoint);
  if (body.tool_choice?.type === "any" || body.thinking?.type === "enabled") return undefined;
  return { ...body, max_tokens: 0 };
}

function buildBody(
  request: ChatCompletionRequest,
  stream: boolean,
  endpoint: AnthropicEndpoint
): AnthropicRequest {
  const contract = resolveAnthropicThinkingContract(request.model);
  const parsed = toAnthropicMessages(request.messages, {
    origin: continuationOrigin(endpoint.baseUrl, request.model),
    systemPlacement: systemPlacement(endpoint, request.model, contract.systemPlacement),
    acceptsAssistantPrefill: contract.acceptsAssistantPrefill
  });
  const tools = toAnthropicTools(request.tools);
  const maxTokens = request.max_tokens ?? 8192;

  const body: AnthropicRequest = {
    model: request.model,
    max_tokens: maxTokens,
    messages: parsed.messages
  };
  if (parsed.system) body.system = parsed.system;
  if (tools?.length) {
    body.tools = tools;
    if (request.tool_choice === "none") {
      body.tool_choice = { type: "none" };
    } else if (request.tool_choice === "required" && !contract.forbidForcedTools) {
      // Anthropic's forced-tool equivalent — "auto" would drop recovery/forced-tool turns.
      body.tool_choice = { type: "any" };
    } else {
      body.tool_choice = { type: "auto" };
    }
  }
  if (request.temperature !== undefined && !contract.omitSampling) {
    body.temperature = request.temperature;
  }
  if (stream) body.stream = true;
  const thinking = buildAnthropicThinking({
    modelId: request.model,
    maxTokens,
    ...(request.enable_thinking !== undefined ? { enableThinking: request.enable_thinking } : {}),
    ...(request.thinking_budget !== undefined ? { thinkingBudget: request.thinking_budget } : {}),
    ...(request.reasoning_effort ? { reasoningEffort: request.reasoning_effort } : {})
  });
  if (thinking.thinking) body.thinking = thinking.thinking;
  if (thinking.output_config) body.output_config = thinking.output_config;
  // Always: Anthropic caches nothing without breakpoints, and every Mokun
  // turn re-sends the same tools + system + history prefix.
  applyPromptCaching(body);
  return body;
}

/** Catalog seed, escalated to `leading_only` once the endpoint rejects a system row. */
function systemPlacement(
  endpoint: AnthropicEndpoint,
  model: string,
  preferred: ProviderSystemPlacement
): ProviderSystemPlacement {
  return resolveEffectiveSystemPlacement(model, preferred, gatewayServingIdentity(endpoint, model));
}

function validateBody(body: AnthropicRequest, model: string, endpoint: AnthropicEndpoint): void {
  const issues = validateProviderRequest(body, {
    wire: "anthropic_messages",
    provider: "anthropic",
    model,
    systemPlacement: systemPlacement(
      endpoint,
      model,
      resolveAnthropicThinkingContract(model).systemPlacement
    )
  });
  if (issues.length > 0) throw new ProviderRequestLayoutError(issues);
}
