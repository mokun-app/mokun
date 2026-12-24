/**
 * Hosted OpenAI-compatible APIs reject unknown body fields with HTTP 400
 * while still serving GET /models — so the UI looks healthy until the first
 * chat. This module decides which *provider-level* fields are safe.
 *
 * Model-family + effort remaps live in `hosted-chat-wire.ts` /
 * `openai-chat-wire.ts` and run on top of this policy.
 */

import { isLocalServingProviderUrl } from "../models/provider-url-utils.js";
import { modelRequiresMaxCompletionTokens } from "./openai-chat-wire.js";
import { isOpenAiGptReasoningGeneration, modelWireFamilyId } from "../models/model-identity.js";
import {
  isAggregatorEndpoint,
  isAzureFoundryEndpoint,
  isDashscopeCompatEndpoint,
  isFireworksEndpoint,
  isFirstPartyChatEndpoint,
  isGeminiEndpoint,
  isGroqEndpoint,
  isNativeThinkingEndpoint,
  isOpenAiFirstPartyEndpoint,
  isOpenCodeEndpoint,
  isOpenRouterEndpoint,
  isStrictCompatEndpoint
} from "./remote-host-detect.js";
import {
  resolveCacheAffinity,
  withCacheAffinity,
  type CacheAffinityCarrier
} from "./host-cache-policy.js";
import { UNPROCESSABLE_DROP_FIELDS } from "./wire-rejection.js";
import { CHATGPT_PLAN_PROVIDER_ID } from "./chatgpt-plan/chatgpt-plan-protocol.js";

export type RemoteWirePolicy = {
  /** OpenAI `stream_options.include_usage`. */
  allowStreamOptions: boolean;
  /** OpenAI sampling param — rejected by some shims (Gemini AI Studio history). */
  allowPresencePenalty: boolean;
  /**
   * Whether this host accepts a `reasoning_effort` field at all.
   * Value remapping / model gating happens in hosted-chat-wire.ts.
   */
  allowReasoningEffort: boolean;
  /**
   * Whether `tool_choice: "required"` (or object form) is safe on the wire
   * while thinking is active.
   *
   * Hosted thinking stacks (Dashscope / Qwen-compat proxies, DeepSeek via
   * EdenAI/Azure shims) reject required while the model is in thinking mode —
   * and some models enter thinking server-side even when the client omits
   * enable_thinking. When false, the gateway coerces required → auto unless
   * thinking is explicitly off (OpenCode shape). Loopback keeps required so
   * a recovery turn can still ask a local model for a call.
   */
  allowToolChoiceRequired: boolean;
  /**
   * Aliyun Dashscope OpenAI-compat: put top-level `enable_thinking`
   * (+ optional `thinking_budget`) on the wire. Aggregators (EdenAI, Portkey,
   * LiteLLM, …) must not inherit this — they route many labs, and the Aliyun
   * field 400s OpenAI/Claude/Gemini behind the same `/models` list.
   */
  forwardEnableThinking: boolean;
  /** Final body fields accepted by this endpoint family. */
  acceptedTopLevelFields: readonly string[];
  /** Provider/model parameter remaps applied before allowlist validation. */
  parameterMappings: Readonly<Record<string, string>>;
  /** GPT-5 tool turns require explicit none; other families may allow effort. */
  reasoningEffortWithTools: "allowed" | "none_only" | "forbidden";
  /** Fields eligible for mutation-backed retry after a 422. */
  dropParamsOnUnprocessable: readonly string[];
  /**
   * Where this host takes the per-chat cache-routing key the orchestrator
   * puts in `prompt_cache_key` (`mokun-<sessionId>`), so every turn lands on
   * the machine that holds the warm prefix ({@link resolveCacheAffinity}).
   * Hosts without a carrier never see the key.
   */
  cacheAffinity?: CacheAffinityCarrier;
  /** OpenAI extended prompt-cache retention, sent beside the cache key. */
  promptCacheRetention?: string;
  /**
   * A router that passes Anthropic's `cache_control` through (OpenRouter):
   * Claude caches nothing without it, unlike OpenAI / DeepSeek / Gemini.
   */
  routedAnthropicCacheControl?: boolean;
  /** Static headers this host reads on every chat request. */
  requestHeaders?: Readonly<Record<string, string>>;
  /**
   * `extra_content` a current-turn tool call must carry when its original was
   * never received (model switched mid-loop, signature lost). Only set where
   * the provider documents a skip value.
   */
  toolCallContinuationFallback?: Readonly<Record<string, unknown>>;
};

const HOSTED_CHAT_FIELDS = [
  "model",
  "messages",
  "temperature",
  "top_p",
  "presence_penalty",
  "tools",
  "tool_choice",
  "max_tokens",
  "max_completion_tokens",
  "stream",
  "stream_options",
  "reasoning_effort",
  "response_format",
  "parallel_tool_calls"
] as const;

/**
 * Host allowlists must include every top-level dialect field that
 * `hosted-chat-wire` may emit for that host — otherwise pre-send validation
 * rejects a body the wire layer deliberately shaped (DeepSeek Think High).
 *
 * - Native DeepSeek / Azure DeepSeek-family / Moonshot / Z.AI / MiniMax
 *   → `thinking: { type }` (+ MiniMax `reasoning_split`)
 * - OpenRouter unified reasoning object → `reasoning: { effort }`
 * - Dashscope / Aliyun → `enable_thinking` (+ optional `thinking_budget`)
 * - Aggregators (EdenAI / Portkey / LiteLLM / HF router / …) may pass through
 *   thinking/reasoning/enable_thinking when the *model* dialect emits them
 */
const NATIVE_THINKING_CHAT_FIELDS = [...HOSTED_CHAT_FIELDS, "thinking", "reasoning_split"] as const;
const OPENROUTER_CHAT_FIELDS = [
  ...HOSTED_CHAT_FIELDS,
  "reasoning",
  "provider",
  "cache_control"
] as const;
const AZURE_CHAT_FIELDS = NATIVE_THINKING_CHAT_FIELDS;
const AGGREGATOR_CHAT_FIELDS = [
  ...HOSTED_CHAT_FIELDS,
  "thinking",
  "reasoning",
  "reasoning_split",
  "enable_thinking",
  "thinking_budget"
] as const;

const DASHScope_CHAT_FIELDS = [
  ...HOSTED_CHAT_FIELDS,
  "enable_thinking",
  "thinking_budget"
] as const;

const FULL_CAPABILITIES = {
  acceptedTopLevelFields: HOSTED_CHAT_FIELDS,
  parameterMappings: {},
  reasoningEffortWithTools: "allowed" as const,
  dropParamsOnUnprocessable: UNPROCESSABLE_DROP_FIELDS
};

/** Reasoning generations take `max_completion_tokens`; `gpt-<N>` tool turns need effort `none`. */
function modelCapabilityPatch(
  modelId: string
): Partial<Pick<RemoteWirePolicy, "parameterMappings" | "reasoningEffortWithTools">> | undefined {
  if (!modelRequiresMaxCompletionTokens(modelId)) return undefined;
  return {
    parameterMappings: { max_tokens: "max_completion_tokens" },
    ...(isOpenAiGptReasoningGeneration(modelId)
      ? { reasoningEffortWithTools: "none_only" as const }
      : {})
  };
}

const OPENAI_COMPAT_FULL: RemoteWirePolicy = {
  allowStreamOptions: true,
  allowPresencePenalty: true,
  allowReasoningEffort: true,
  allowToolChoiceRequired: false,
  forwardEnableThinking: false,
  ...FULL_CAPABILITIES
};

/** First-party OpenAI: 24 h prompt-cache retention beside the cache key (same price). */
const OPENAI_FIRST_PARTY: RemoteWirePolicy = {
  ...OPENAI_COMPAT_FULL,
  promptCacheRetention: "24h"
};

/** Native DeepSeek / Moonshot / Z.AI / MiniMax Chat Completions — `thinking:{type}` dialect. */
const DEEPSEEK_NATIVE: RemoteWirePolicy = {
  ...OPENAI_COMPAT_FULL,
  acceptedTopLevelFields: NATIVE_THINKING_CHAT_FIELDS
};

/**
 * OpenRouter — unified `reasoning:{effort}` object (used for DeepSeek and
 * other routed reasoning models; builder only emits it when needed).
 */
const OPENROUTER_COMPAT: RemoteWirePolicy = {
  ...OPENAI_COMPAT_FULL,
  acceptedTopLevelFields: OPENROUTER_CHAT_FIELDS,
  routedAnthropicCacheControl: true,
  // App attribution (openrouter.ai/docs/app-attribution): the app name only.
  requestHeaders: { "X-Title": "Mokun" }
};

/** Azure OpenAI-compat — may host DeepSeek-family with native `thinking`. */
const AZURE_COMPAT: RemoteWirePolicy = {
  ...OPENAI_COMPAT_FULL,
  acceptedTopLevelFields: AZURE_CHAT_FIELDS
};

/** Gemini OpenAI-compat (`…/v1beta/openai`): docs support stream_options +
 * reasoning_effort; presence_penalty has a long history of 400s — keep off. */
const GEMINI_OPENAI_COMPAT: RemoteWirePolicy = {
  allowStreamOptions: true,
  allowPresencePenalty: false,
  allowReasoningEffort: true,
  allowToolChoiceRequired: false,
  forwardEnableThinking: false,
  ...FULL_CAPABILITIES,
  // Gemini 3 400s on a current-turn function call without a thought signature;
  // this is the documented value for "cannot be provided"
  // (ai.google.dev/gemini-api/docs/generate-content/thought-signatures).
  toolCallContinuationFallback: {
    google: { thought_signature: "skip_thought_signature_validator" }
  }
};

/** Fireworks: no stream_options / max_completion_tokens (see hosted-chat-wire). */
const FIREWORKS: RemoteWirePolicy = {
  allowStreamOptions: false,
  allowPresencePenalty: true,
  allowReasoningEffort: true,
  allowToolChoiceRequired: false,
  forwardEnableThinking: false,
  ...FULL_CAPABILITIES,
  acceptedTopLevelFields: HOSTED_CHAT_FIELDS.filter((field) => field !== "stream_options")
};

/** Groq: stream_options + reasoning_effort ok; presence_penalty unsupported. */
const GROQ: RemoteWirePolicy = {
  allowStreamOptions: true,
  allowPresencePenalty: false,
  allowReasoningEffort: true,
  allowToolChoiceRequired: false,
  forwardEnableThinking: false,
  ...FULL_CAPABILITIES
};

/**
 * Unknown custom OpenAI-compat URLs (LiteLLM at a company domain, …). Extra
 * dialect fields are allowed so a DeepSeek/Qwen route can emit them; 400/422
 * drop retries strip whatever that host actually rejects.
 */
const HOSTED_DEFAULT: RemoteWirePolicy = {
  allowStreamOptions: true,
  allowPresencePenalty: true,
  allowReasoningEffort: true,
  allowToolChoiceRequired: false,
  forwardEnableThinking: false,
  ...FULL_CAPABILITIES,
  acceptedTopLevelFields: AGGREGATOR_CHAT_FIELDS
};

/** Aliyun Dashscope OpenAI-compat thinking toggle — not multi-lab aggregators. */
const DASHSCOPE_COMPAT: RemoteWirePolicy = {
  allowStreamOptions: true,
  allowPresencePenalty: true,
  allowReasoningEffort: true,
  allowToolChoiceRequired: false,
  forwardEnableThinking: true,
  ...FULL_CAPABILITIES,
  acceptedTopLevelFields: DASHScope_CHAT_FIELDS
};

/**
 * Multi-lab OpenAI-compat aggregators. Extra dialect fields are *allowed* so a
 * DeepSeek/Claude/Qwen route can emit them; they are not blindly forwarded.
 */
const AGGREGATOR_COMPAT: RemoteWirePolicy = {
  allowStreamOptions: true,
  allowPresencePenalty: true,
  allowReasoningEffort: true,
  allowToolChoiceRequired: false,
  forwardEnableThinking: false,
  ...FULL_CAPABILITIES,
  acceptedTopLevelFields: AGGREGATOR_CHAT_FIELDS
};

/**
 * OpenCode Go: a multi-lab gateway that accepts every dialect field of the
 * lab behind a route. It asks coding agents to name themselves with their own
 * user agent instead of an SDK default.
 */
const OPENCODE_COMPAT: RemoteWirePolicy = {
  ...AGGREGATOR_COMPAT,
  requestHeaders: { "User-Agent": "Mokun" }
};

/** Cerebras / SambaNova / NIM / Perplexity — Groq-style strict Chat Completions. */
const STRICT_COMPAT: RemoteWirePolicy = {
  allowStreamOptions: false,
  allowPresencePenalty: false,
  allowReasoningEffort: true,
  allowToolChoiceRequired: false,
  forwardEnableThinking: false,
  ...FULL_CAPABILITIES,
  acceptedTopLevelFields: HOSTED_CHAT_FIELDS.filter((field) => field !== "stream_options")
};

/**
 * Loopback keeps `required`. Hosted policies that disallow it coerce to `auto`
 * unless thinking is explicitly off (forced-tool still works on Fast).
 * `none` / `auto` / undefined pass through unchanged.
 */
export function coerceWireToolChoice(
  toolChoice: "auto" | "none" | "required" | undefined,
  policy: RemoteWirePolicy | null,
  options?: { enableThinking?: boolean }
): "auto" | "none" | "required" | undefined {
  if (toolChoice !== "required") return toolChoice;
  if (policy === null || policy.allowToolChoiceRequired) return toolChoice;
  // Explicit no-think turns may keep required — Dashscope only rejects the
  // combo while thinking mode is active.
  if (options?.enableThinking === false) return toolChoice;
  return "auto";
}

/** First match wins; a host the list does not know falls back to the provider id, then to the generic hosted policy. */
const HOST_POLICIES: readonly (readonly [
  (provider: string | undefined, baseUrl: string) => boolean,
  RemoteWirePolicy
])[] = [
  [isGeminiEndpoint, GEMINI_OPENAI_COMPAT],
  [isFireworksEndpoint, FIREWORKS],
  [isGroqEndpoint, GROQ],
  [isOpenRouterEndpoint, OPENROUTER_COMPAT],
  [isOpenCodeEndpoint, OPENCODE_COMPAT],
  [isDashscopeCompatEndpoint, DASHSCOPE_COMPAT],
  [isNativeThinkingEndpoint, DEEPSEEK_NATIVE],
  [isAzureFoundryEndpoint, AZURE_COMPAT],
  [(_provider, baseUrl) => isOpenAiFirstPartyEndpoint(baseUrl), OPENAI_FIRST_PARTY],
  [(_provider, baseUrl) => isFirstPartyChatEndpoint(baseUrl), OPENAI_COMPAT_FULL],
  [isAggregatorEndpoint, AGGREGATOR_COMPAT],
  [(_provider, baseUrl) => isStrictCompatEndpoint(baseUrl), STRICT_COMPAT]
];

const PROVIDER_FALLBACK_POLICIES: Readonly<Record<string, RemoteWirePolicy>> = {
  openai: OPENAI_COMPAT_FULL,
  xai: OPENAI_COMPAT_FULL,
  together: OPENAI_COMPAT_FULL,
  mistral: OPENAI_COMPAT_FULL,
  azure: AZURE_COMPAT
};

/**
 * Resolve the wire policy for a provider base URL.
 * Returns `null` for local serving stacks, including LM Studio/Ollama on a
 * private or link-local address. LAN transport still streams in the gateway.
 */
export function resolveRemoteWirePolicy(args: {
  provider?: string;
  baseUrl: string;
  modelId?: string;
}): RemoteWirePolicy | null {
  const policy = resolveHostPolicy(args);
  return policy && withCacheAffinity(policy, resolveCacheAffinity(args.provider, args.baseUrl));
}

function resolveHostPolicy(args: {
  provider?: string;
  baseUrl: string;
  modelId?: string;
}): RemoteWirePolicy | null {
  if (isLocalServingProviderUrl(args.baseUrl, args.provider)) return null;
  // First-party host, but the plan route takes none of OpenAI's cache retention.
  if (args.provider === CHATGPT_PLAN_PROVIDER_ID) return OPENAI_COMPAT_FULL;
  // Per-family overrides read the model an alias (Azure deployment) stands for.
  const modelId = args.modelId && modelWireFamilyId(args.modelId, args.baseUrl);

  const byHost = HOST_POLICIES.find(([matches]) => matches(args.provider, args.baseUrl));
  const basePolicy =
    byHost?.[1] ?? PROVIDER_FALLBACK_POLICIES[args.provider ?? ""] ?? HOSTED_DEFAULT;
  return applyModelCapabilityOverride(basePolicy, modelId);
}

function applyModelCapabilityOverride(
  policy: RemoteWirePolicy,
  modelId: string | undefined
): RemoteWirePolicy {
  const patch = modelId ? modelCapabilityPatch(modelId) : undefined;
  if (!patch) return policy;
  return {
    ...policy,
    ...patch,
    parameterMappings: { ...policy.parameterMappings, ...(patch.parameterMappings ?? {}) }
  };
}

/** Move each present `source` field to its `target` name; an already-set target wins. */
export function renameWireFields(
  payload: Record<string, unknown>,
  renames: Readonly<Record<string, string>>
): void {
  for (const [source, target] of Object.entries(renames)) {
    if (payload[source] === undefined || payload[target] !== undefined) continue;
    payload[target] = payload[source];
    delete payload[source];
  }
}

/** Apply only mappings declared by the resolved capability row. */
export function applyWireParameterMappings(
  payload: Record<string, unknown>,
  policy: RemoteWirePolicy
): void {
  renameWireFields(payload, policy.parameterMappings);
}

export { applyHostedChatWire, type HostedReasoningEffort } from "./hosted-chat-wire.js";
