/**
 * OpenAI Chat Completions wire constraints for the reasoning generations
 * (`gpt-<N>` with N >= 5, every `o<N>`).
 *
 * Sources (OpenAI + Azure docs):
 * - Chat Completions create:
 *   https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create
 *   - `max_tokens` is deprecated and "not compatible with o-series models";
 *     use `max_completion_tokens` (covers visible + reasoning tokens).
 *   - `stop` is "Not supported with latest reasoning models o3 and o4-mini".
 *   - `reasoning_effort` is the Chat Completions control for reasoning models
 *     (`none|minimal|low|medium|high|xhigh|max`).
 * - Reasoning guide: Chat Completions remains supported; Responses preferred.
 *   https://developers.openai.com/api/docs/guides/reasoning
 * - Azure OpenAI reasoning models (GPT-5 / o-series) Chat Completions:
 *   unsupported: temperature, top_p, presence_penalty, frequency_penalty,
 *   logprobs, top_logprobs, logit_bias, max_tokens.
 *   https://learn.microsoft.com/azure/ai-foundry/openai/how-to/reasoning
 * - Model pages (e.g. gpt-5.6-luna) still list Chat Completions
 *   `v1/chat/completions` as a supported endpoint.
 *
 * Reasoning IDs also reject `max_tokens` with the same "Use
 * max_completion_tokens instead" 400 — a generation is classified by its
 * number, so a new one needs no table row. Every `gpt-<N>-chat*` needs that
 * remap too; sampling is omitted only for the reasoning subset, `chat_tuned`
 * keeps temperature/top_p.
 */

import { CHATGPT_PLAN_PROVIDER_ID } from "./chatgpt-plan/chatgpt-plan-protocol.js";
import {
  isOpenAiGptReasoningGeneration,
  resolveOpenAiChatWireKind
} from "../models/model-identity.js";
import { isModelNotFoundError } from "./provider-error-classes.js";
import { isLocalProvider } from "../models/provider-registry.js";
import {
  isDeepSeekEndpoint,
  isGeminiEndpoint,
  isGroqEndpoint,
  isMistralEndpoint,
  isXaiEndpoint
} from "./remote-host-detect.js";

/** Reasoning-generation Chat Completions need max_completion_tokens, not max_tokens. */
export function modelRequiresMaxCompletionTokens(modelId: string): boolean {
  const kind = resolveOpenAiChatWireKind(modelId);
  return kind === "reasoning" || kind === "chat_tuned";
}

/**
 * `gpt-<N>` (N >= 5) on Chat Completions rejects tools unless reasoning_effort is
 * explicitly `"none"` (server default is medium). Official workaround —
 * Responses API is the long-term path.
 *
 * Error shape: "Function tools with reasoning_effort are not
 * supported for gpt-5.6-luna in /v1/chat/completions. To use function tools,
 * use /v1/responses or set reasoning_effort to 'none'."
 *
 * OpenAI reasoning summaries (the user-visible thinking blocks) are also
 * Responses-only: Chat Completions never emits `reasoning_content` for this
 * family even when effort is honored.
 */
export function openAiChatToolsRequireReasoningNone(modelId: string): boolean {
  return (
    isOpenAiGptReasoningGeneration(modelId) && resolveOpenAiChatWireKind(modelId) !== "chat_tuned"
  );
}

/** True when the user/orchestrator asked for thinking rather than none/off. */
export function openAiReasoningThinkingRequested(args: {
  enableThinking?: boolean;
  reasoningEffort?: string;
}): boolean {
  if (args.enableThinking === false) return false;
  if (args.reasoningEffort === "none") return false;
  return args.enableThinking === true || Boolean(args.reasoningEffort);
}

/**
 * First-party OpenAI, Azure Foundry v1, OpenRouter, Together, Fireworks, and
 * generic OpenAI-compat proxies (LiteLLM, custom) all expose `/v1/responses`
 * next to `/v1/chat/completions`. Native non-OpenAI APIs never serve GPT-5.6.
 *
 * The GPT-5.6 tools+reasoning 400 is a *model* constraint on Chat Completions
 * wherever the request is forwarded upstream — not an OpenAI-only host quirk.
 * Unknown hosts: try Responses; a missing endpoint stands down to Completions.
 */
const NATIVE_NON_OPENAI_RESPONSES_PROVIDERS = new Set([
  "anthropic",
  "gemini",
  "deepseek",
  "groq",
  "mistral",
  "xai"
]);

/** Databricks Foundation Model APIs — pay-per-token OpenAI passthrough. */
function isDatabricksServingHost(args: { provider?: string; baseUrl?: string }): boolean {
  const hay = `${args.provider ?? ""} ${args.baseUrl ?? ""}`.toLowerCase();
  return /databricks\.com|azuredatabricks\.net/.test(hay);
}

/**
 * Serving-host model IDs, including aggregator routes:
 * `databricks-gpt-5-6-luna`, `databricks/databricks-gpt-5-6-luna@eu`.
 * Shape follows the model, not the proxy hostname — EdenAI/LiteLLM still
 * forward to Databricks FM API which 400s on `store` / `reasoning.summary`.
 */
export function isDatabricksServedModel(modelId: string | undefined): boolean {
  if (!modelId) return false;
  const id = modelId.trim().toLowerCase();
  const slash = id.indexOf("/");
  const author = slash > 0 ? id.slice(0, slash) : "";
  const rest = slash > 0 ? id.slice(slash + 1) : id;
  return author === "databricks" || rest.startsWith("databricks-") || id.startsWith("databricks-");
}

export function hostSupportsOpenAiResponses(args: {
  provider?: string;
  baseUrl?: string;
}): boolean {
  const provider = args.provider?.trim().toLowerCase();
  if (
    provider &&
    (NATIVE_NON_OPENAI_RESPONSES_PROVIDERS.has(provider) || isLocalProvider(provider))
  )
    return false;
  const url = args.baseUrl ?? "";
  if (!url) return true;
  return ![
    isGeminiEndpoint,
    isGroqEndpoint,
    isDeepSeekEndpoint,
    isXaiEndpoint,
    isMistralEndpoint
  ].some((probe) => probe(undefined, url));
}

/**
 * Host-level Responses body constraints. Databricks FM API 400s on `store`
 * (even false) and does not document `reasoning.summary`; effort vocab is
 * low|medium|high only.
 * https://docs.databricks.com/aws/en/machine-learning/foundation-model-apis/api-reference
 */
export type OpenAiResponsesHostShape = {
  omitStore: boolean;
  includeReasoningSummary: boolean;
  reasoningEffortVocab: "openai" | "low_medium_high";
  /** The host serves no Chat Completions: every request is a Responses request. */
  responsesOnly?: true;
  /** Request fields the host rejects. */
  omitFields?: readonly string[];
  /** Function tools must sit in a namespace of this name (and replayed calls name it). */
  toolNamespace?: string;
};

/**
 * ChatGPT plan usage (`api.openai.com/v1/responses` with a sign-in token): no
 * Chat Completions, and a fixed list of Responses fields it refuses.
 */
export const CHATGPT_PLAN_RESPONSES_SHAPE: OpenAiResponsesHostShape = {
  omitStore: false,
  includeReasoningSummary: true,
  reasoningEffortVocab: "openai",
  responsesOnly: true,
  omitFields: ["max_output_tokens", "prompt_cache_key", "prompt_cache_retention"],
  toolNamespace: "mokun"
};

const DATABRICKS_RESPONSES_SHAPE: OpenAiResponsesHostShape = {
  omitStore: true,
  includeReasoningSummary: false,
  reasoningEffortVocab: "low_medium_high"
};

const OPENAI_RESPONSES_SHAPE: OpenAiResponsesHostShape = {
  omitStore: false,
  includeReasoningSummary: true,
  reasoningEffortVocab: "openai"
};

export function resolveOpenAiResponsesHostShape(args: {
  provider?: string;
  baseUrl?: string;
  modelId?: string;
}): OpenAiResponsesHostShape {
  if (args.provider === CHATGPT_PLAN_PROVIDER_ID) return CHATGPT_PLAN_RESPONSES_SHAPE;
  if (isDatabricksServingHost(args) || isDatabricksServedModel(args.modelId)) {
    return DATABRICKS_RESPONSES_SHAPE;
  }
  return OPENAI_RESPONSES_SHAPE;
}

/** Map a requested effort onto a host's documented Responses vocab. */
export function mapOpenAiResponsesReasoningEffort(
  effort: string | undefined,
  vocab: OpenAiResponsesHostShape["reasoningEffortVocab"]
): string | undefined {
  if (!effort || effort === "default") return undefined;
  if (vocab === "openai") return effort;
  if (effort === "none" || effort === "minimal") return undefined;
  if (effort === "low" || effort === "medium" || effort === "high") return effort;
  return "high";
}

/**
 * 404/405/501 on `/responses` — host has Chat Completions only. A 404 that
 * names a missing MODEL is not a missing endpoint: latching the fallback on it
 * would retire Responses for every model this gateway serves.
 */
export function isMissingOpenAiResponsesEndpoint(error: unknown): boolean {
  const status = (error as { status?: number } | undefined)?.status;
  if (status !== 404 && status !== 405 && status !== 501) return false;
  return !isModelNotFoundError(error);
}

/**
 * Route GPT-5 reasoning + thinking-on onto Responses so effort is actually
 * sent and summaries can surface as thinking blocks. Thinking-off stays on
 * Chat Completions with the existing `reasoning_effort: none` tool contract.
 * Hosts without `/responses` stand down via `isMissingOpenAiResponsesEndpoint`.
 */
export function shouldUseOpenAiResponses(args: {
  provider?: string;
  baseUrl?: string;
  modelId: string;
  enableThinking?: boolean;
  reasoningEffort?: string;
}): boolean {
  if (args.provider === CHATGPT_PLAN_PROVIDER_ID) return true;
  if (!hostSupportsOpenAiResponses(args)) return false;
  if (!openAiChatToolsRequireReasoningNone(args.modelId)) return false;
  return openAiReasoningThinkingRequested(args);
}

function payloadHasFunctionTools(payload: Record<string, unknown>): boolean {
  return Array.isArray(payload.tools) && payload.tools.length > 0;
}

/**
 * Resolve the Chat Completions `reasoning_effort` for OpenAI / routed OpenAI
 * models. When tools are present on GPT-5.*, always return `"none"` — omitting
 * the field is not enough (OpenAI applies a non-none default server-side).
 */
export function resolveOpenAiChatReasoningEffort(args: {
  modelId: string;
  payload: Record<string, unknown>;
  requested?: "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max" | "default";
}): "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max" | undefined {
  const id = args.modelId.trim();
  if (payloadHasFunctionTools(args.payload) && openAiChatToolsRequireReasoningNone(id)) {
    return "none";
  }
  if (!args.requested || args.requested === "default") return undefined;
  return args.requested;
}

/**
 * Mutate a Chat Completions body so it matches OpenAI's reasoning-generation
 * contract. Safe to call for any model — no-op for the standard wire kind.
 */
export function applyOpenAiChatWire(payload: Record<string, unknown>, modelId: string): void {
  const kind = resolveOpenAiChatWireKind(modelId);
  if (kind === "standard") return;

  if (typeof payload.max_tokens === "number") {
    payload.max_completion_tokens = payload.max_tokens;
    delete payload.max_tokens;
  }

  if (kind !== "reasoning") return;

  // Sampling / logits controls — rejected on reasoning chat models (Azure +
  // OpenAI practice). Omitting leaves the server default (temperature=1).
  delete payload.temperature;
  delete payload.top_p;
  delete payload.presence_penalty;
  delete payload.frequency_penalty;
  delete payload.logit_bias;
  delete payload.logprobs;
  delete payload.top_logprobs;
  if (payload.n !== undefined && payload.n !== 1) {
    delete payload.n;
  }
  // Documented unsupported on o3 / o4-mini; omit for the whole reasoning family.
  delete payload.stop;
}
