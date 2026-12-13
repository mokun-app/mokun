/**
 * Hosted OpenAI-compatible Chat Completions wire shaping — one mechanism for
 * every remote provider Mokun ships, so unknown/local fields and model-family
 * mismatches cannot 400 a chat while /models still looks healthy.
 *
 * Host-level field allowlists live in `remote-wire-policy.ts`. Model-family
 * transforms for OpenAI GPT-5 / o-series live in `openai-chat-wire.ts`. This
 * module dispatches the rest and decides the final `reasoning_effort` value.
 *
 * Spec citations:
 * - OpenAI: see openai-chat-wire.ts
 * - Gemini OpenAI compat: https://ai.google.dev/gemini-api/docs/openai
 *   (reasoning_effort + stream_options supported; presence_penalty historically
 *   rejected on AI Studio — still stripped)
 * - DeepSeek: https://api-docs.deepseek.com/guides/thinking_mode
 *   thinking:{type}, reasoning_effort low|high|max (medium→high, xhigh→max)
 *   OpenRouter DeepSeek uses unified `reasoning: { effort }` — not native thinking.
 * - xAI: https://docs.x.ai/docs — reasoning models reject presence/frequency/stop;
 *   prefer max_completion_tokens; reasoning_effort on grok-4.3+ (not grok-4.20)
 * - Kimi / GLM / MiniMax / DeepSeek family dialects: hosted-family-thinking.ts
 * - Groq: https://console.groq.com/docs/api-reference — penalties/logprobs
 *   unsupported; reasoning_effort vocab is model-family specific
 * - Fireworks: no stream_options / max_completion_tokens (use max_tokens)
 * - Together: reasoning_effort low|medium|high on GPT-OSS
 * - Mistral: reasoning_effort on select Small/Medium models only
 * - OpenRouter: passthrough; apply OpenAI family rules when routing openai/*
 */

import {
  isOpenAiModelFamily,
  isOpenAiReasoningChatModel,
  routedAuthor,
  unwrapRoutedModelId
} from "../models/model-identity.js";
import { applyOpenAiChatWire, resolveOpenAiChatReasoningEffort } from "./openai-chat-wire.js";
import type { RemoteWirePolicy } from "./remote-wire-policy.js";
import {
  detectHostedThinkingFamily,
  detectOpenModelFamily,
  type HostedThinkingFamily
} from "../models/open-model-family-policy.js";
import {
  applyHostedFamilyThinking,
  hostedFamilyOwnsEffort,
  type HostedReasoningEffort
} from "./hosted-family-thinking.js";
import { resolveChatHostKind, type ChatHostKind } from "./remote-host-detect.js";

export type { HostedReasoningEffort };

function isOpenAiFamilyModel(modelId: string): boolean {
  const author = routedAuthor(modelId);
  if (author === "openai") return true;
  return isOpenAiModelFamily(modelId);
}

function remapMaxTokensToCompletion(payload: Record<string, unknown>): void {
  if (typeof payload.max_tokens === "number") {
    payload.max_completion_tokens = payload.max_tokens;
    delete payload.max_tokens;
  }
}

function stripSamplingAndStop(payload: Record<string, unknown>): void {
  delete payload.temperature;
  delete payload.top_p;
  delete payload.presence_penalty;
  delete payload.frequency_penalty;
  delete payload.logit_bias;
  delete payload.logprobs;
  delete payload.top_logprobs;
  delete payload.stop;
  if (payload.n !== undefined && payload.n !== 1) delete payload.n;
}

function isXaiReasoningModel(modelId: string): boolean {
  const id = unwrapRoutedModelId(modelId).toLowerCase();
  // grok-4* reasoning variants + explicit -reasoning suffixes.
  if (/reasoning/i.test(id)) return true;
  if (/^grok-4(?:$|[.\-_/])/.test(id) && !/non-?reasoning/i.test(id)) return true;
  return false;
}

function isMistralReasoningEffortModel(modelId: string): boolean {
  const id = unwrapRoutedModelId(modelId).toLowerCase();
  // Docs: mistral-small-latest / mistral-medium-3.5 (+ dated variants).
  // Magistral / codestral / ministral reject the parameter (400).
  if (/magistral|codestral|ministral|pixtral/.test(id)) return false;
  return /mistral-small|mistral-medium/.test(id);
}

function isGroqQwenReasoning(modelId: string): boolean {
  return /qwen/i.test(unwrapRoutedModelId(modelId));
}

function isGptOssModel(modelId: string): boolean {
  return detectOpenModelFamily(unwrapRoutedModelId(modelId)) === "gpt-oss";
}

/** Qwen / Dashscope routes on an aggregator still speak `enable_thinking`. */
function looksAliyunThinkingModel(modelId: string): boolean {
  const id = modelId.trim().toLowerCase();
  if (/deepseek/.test(id)) return false;
  return /qwen|dashscope|aliyun/.test(id);
}

function mapFireworksEffort(
  modelId: string,
  effort: HostedReasoningEffort | undefined
): HostedReasoningEffort | undefined {
  if (!effort) return undefined;
  if (isGptOssModel(modelId) || isOpenAiFamilyModel(modelId)) {
    if (effort === "none" || effort === "minimal") return "low";
    if (effort === "xhigh" || effort === "max" || effort === "default") return "high";
    if (effort === "low" || effort === "medium" || effort === "high") return effort;
    return undefined;
  }
  // Non-OSS Fireworks models often reject unknown effort enums — omit.
  return undefined;
}

function mapGroqEffort(
  modelId: string,
  effort: HostedReasoningEffort | undefined
): HostedReasoningEffort | undefined {
  if (!effort) return undefined;
  if (isGroqQwenReasoning(modelId)) {
    // Qwen on Groq: only none | default.
    if (effort === "none" || effort === "minimal") return "none";
    return "default";
  }
  if (isGptOssModel(modelId)) {
    if (effort === "none" || effort === "minimal") return "low";
    if (effort === "low") return "low";
    if (effort === "high" || effort === "xhigh" || effort === "max") return "high";
    return "medium";
  }
  // Other Groq models reject unknown reasoning_effort values.
  return undefined;
}

function mapTogetherEffort(
  modelId: string,
  effort: HostedReasoningEffort | undefined
): HostedReasoningEffort | undefined {
  if (!effort || !isGptOssModel(modelId)) return undefined;
  if (effort === "none" || effort === "minimal") return "low";
  if (effort === "low") return "low";
  if (effort === "high" || effort === "xhigh" || effort === "max") return "high";
  return "medium";
}

function mapMistralEffort(
  modelId: string,
  effort: HostedReasoningEffort | undefined
): HostedReasoningEffort | undefined {
  if (!effort || !isMistralReasoningEffortModel(modelId)) return undefined;
  // API accepts a wide enum; older Small builds only reliably accept none|high.
  // Pass through official values; drop "max"/"default" which aren't Mistral's.
  if (effort === "max" || effort === "default") return "high";
  return effort;
}

function applyOpenAiFamilyIfNeeded(
  kind: ChatHostKind,
  modelId: string,
  payload: Record<string, unknown>
): void {
  if (kind === "openai" || kind === "azure") {
    applyOpenAiChatWire(payload, unwrapRoutedModelId(modelId));
    return;
  }
  // Shape by unwrapped model id on any router that may host GPT-5 / o-series
  // (OpenRouter, Together, custom shims) — not only openai/azure. Fireworks
  // rejects max_completion_tokens and never gets the OpenAI remap.
  if (isOpenAiFamilyModel(modelId) || isOpenAiReasoningChatModel(unwrapRoutedModelId(modelId))) {
    applyOpenAiChatWire(payload, unwrapRoutedModelId(modelId));
  }
}

/** Provider-specific body transforms, run before the effort is decided. */
function applyHostBodyShape(
  kind: ChatHostKind,
  payload: Record<string, unknown>,
  modelId: string,
  thinkingFamily: HostedThinkingFamily
): void {
  switch (kind) {
    case "openai":
      applyOpenAiFamilyIfNeeded(kind, modelId, payload);
      break;
    case "azure":
    case "openrouter":
      if (thinkingFamily !== "deepseek") applyOpenAiFamilyIfNeeded(kind, modelId, payload);
      break;
    case "xai":
      remapMaxTokensToCompletion(payload);
      if (isXaiReasoningModel(modelId)) stripSamplingAndStop(payload);
      break;
    case "groq":
      // Official: not yet supported by any Groq models — omit to avoid 400s
      // if support stays "accepted but broken" or starts rejecting.
      delete payload.presence_penalty;
      delete payload.frequency_penalty;
      delete payload.logit_bias;
      delete payload.logprobs;
      delete payload.top_logprobs;
      if (payload.n !== undefined && payload.n !== 1) delete payload.n;
      break;
    case "fireworks":
      // Fireworks rejects max_completion_tokens — keep max_tokens.
      if (typeof payload.max_completion_tokens === "number") {
        payload.max_tokens = payload.max_completion_tokens;
        delete payload.max_completion_tokens;
      }
      break;
    case "gemini":
    case "mistral":
    case "deepseek":
      break;
    case "together":
    case "custom":
      // GPT-5 / o-series may be routed via Together or custom shims.
      applyOpenAiFamilyIfNeeded(kind, modelId, payload);
      break;
  }
}

/**
 * The OpenAI-family effort for a route: GPT-5 + tools must send "none" (the
 * host would apply a non-none default otherwise); `forwardResolved` also
 * sends the resolved level when the profile or a reasoning model id allows it.
 */
function openAiRouteEffort(
  args: {
    modelId: string;
    payload: Record<string, unknown>;
    reasoningEffort: HostedReasoningEffort | undefined;
    maySendReasoningControls: boolean;
  },
  forwardResolved: boolean
): HostedReasoningEffort | undefined {
  const unwrapped = unwrapRoutedModelId(args.modelId);
  const resolved = resolveOpenAiChatReasoningEffort({
    modelId: unwrapped,
    payload: args.payload,
    ...(args.reasoningEffort ? { requested: args.reasoningEffort } : {})
  });
  if (resolved === "none" && Array.isArray(args.payload.tools) && args.payload.tools.length > 0) {
    return "none";
  }
  if (
    forwardResolved &&
    resolved &&
    (args.maySendReasoningControls || isOpenAiReasoningChatModel(unwrapped))
  ) {
    return resolved;
  }
  return undefined;
}

function resolveHostEffort(
  kind: ChatHostKind,
  args: {
    modelId: string;
    payload: Record<string, unknown>;
    reasoningEffort: HostedReasoningEffort | undefined;
    maySendReasoningControls: boolean;
    familyEffort: HostedReasoningEffort | undefined;
    preferFamilyEffort: boolean;
  }
): HostedReasoningEffort | undefined {
  const { modelId, reasoningEffort, familyEffort, preferFamilyEffort } = args;
  const familyOr = (mapped: HostedReasoningEffort | undefined) =>
    mapped ?? (preferFamilyEffort ? familyEffort : undefined);
  switch (kind) {
    case "openai":
      return openAiRouteEffort(args, true);
    case "azure":
      return preferFamilyEffort ? familyEffort : openAiRouteEffort(args, true);
    case "openrouter":
      // Native thinking families emit payload.reasoning on OpenRouter.
      if (preferFamilyEffort) return familyEffort;
      if (isOpenAiFamilyModel(modelId)) return openAiRouteEffort(args, true);
      // Non-OpenAI routes: OpenRouter accepts reasoning_effort as a shorthand;
      // unknown routes stay profile-gated.
      return args.maySendReasoningControls ? reasoningEffort : undefined;
    case "gemini":
      // The OpenAI-compat endpoint maps reasoning_effort → thinking_level/budget,
      // so the requested effort is forwarded whatever the local-model profile says.
      return reasoningEffort;
    case "deepseek":
      return familyEffort;
    case "xai":
      return preferFamilyEffort ? familyEffort : undefined;
    case "groq":
      return familyOr(mapGroqEffort(modelId, reasoningEffort));
    case "together":
      return familyOr(mapTogetherEffort(modelId, reasoningEffort));
    case "mistral":
      return mapMistralEffort(modelId, reasoningEffort);
    case "fireworks":
      return familyOr(mapFireworksEffort(modelId, reasoningEffort));
    case "custom":
      if (preferFamilyEffort) return familyEffort;
      if (isOpenAiFamilyModel(modelId)) {
        const forced = openAiRouteEffort(args, false);
        if (forced) return forced;
      }
      return args.maySendReasoningControls ? reasoningEffort : undefined;
  }
}

/**
 * Mutate a remote Chat Completions body for the active hosted provider.
 * Returns the reasoning_effort value that should be placed on the wire
 * (already remapped), or undefined to omit the field. The provider family is
 * read from the live `baseUrl`; the settings provider id decides only when the
 * URL names no known host.
 */
export function applyHostedChatWire(args: {
  payload: Record<string, unknown>;
  provider?: string;
  baseUrl?: string;
  modelId: string;
  hostPolicy: RemoteWirePolicy;
  reasoningEffort?: HostedReasoningEffort;
  enableThinking?: boolean;
  /** When true, local-model profile accepted graded reasoning controls. */
  maySendReasoningControls?: boolean;
}): HostedReasoningEffort | undefined {
  const {
    payload,
    modelId,
    hostPolicy,
    reasoningEffort,
    enableThinking = true,
    maySendReasoningControls = false
  } = args;
  const kind = resolveChatHostKind(args.provider, args.baseUrl);

  if (!hostPolicy.allowPresencePenalty) {
    delete payload.presence_penalty;
  }

  const thinkingFamily = detectHostedThinkingFamily(modelId);
  applyHostBodyShape(kind, payload, modelId, thinkingFamily);

  if (
    typeof enableThinking === "boolean" &&
    (hostPolicy.forwardEnableThinking ||
      (hostPolicy.acceptedTopLevelFields.includes("enable_thinking") &&
        looksAliyunThinkingModel(modelId)))
  ) {
    payload.enable_thinking = enableThinking;
  }

  const allowThinkingField = hostPolicy.acceptedTopLevelFields.includes("thinking");
  const allowReasoningObject = hostPolicy.acceptedTopLevelFields.includes("reasoning");
  // Custom URL pointing at OpenRouter is still the unified `reasoning` object.
  const useOpenRouterReasoning =
    kind === "openrouter" || (allowReasoningObject && !allowThinkingField);
  const familyEffort = applyHostedFamilyThinking({
    payload,
    modelId,
    ...(reasoningEffort ? { reasoningEffort } : {}),
    enableThinking,
    allowThinkingField,
    allowReasoningObject,
    useOpenRouterReasoning
  });

  if (!hostPolicy.allowReasoningEffort) {
    return undefined;
  }

  return resolveHostEffort(kind, {
    modelId,
    payload,
    reasoningEffort,
    maySendReasoningControls,
    familyEffort,
    preferFamilyEffort: hostedFamilyOwnsEffort(
      thinkingFamily,
      useOpenRouterReasoning && allowReasoningObject
    )
  });
}
