/**
 * One owner for provider usage normalization.
 *
 * Every wire reports prompt usage with different semantics:
 *  - OpenAI Chat Completions / Responses: `prompt_tokens` / `input_tokens` is
 *    the WHOLE prompt; cached tokens are a subset of it.
 *  - Anthropic Messages: `input_tokens` counts only the UNCACHED tail;
 *    `cache_read_input_tokens` and `cache_creation_input_tokens` are separate
 *    and must be added to get the prompt the model actually processed.
 *  - Gemini `generateContent`: `promptTokenCount` is the whole prompt with
 *    `cachedContentTokenCount` a subset; `candidatesTokenCount` EXCLUDES
 *    `thoughtsTokenCount`, which is billed as output.
 *
 * Downstream consumers (token calibration, the provider prompt floor, the
 * usage ledger, USD estimates) read one shape: `promptTokens` is always the
 * total prompt; `cachedTokens` (cache reads) and `cacheWriteTokens` are
 * subsets of it. Treating Anthropic's `input_tokens` as the prompt size once
 * poisoned the calibration EMA (ratio clamped to 0.5) — normalize here, never
 * in a consumer.
 */

import type {
  ChatCompletionResponse,
  StreamingTelemetryCallbacks
} from "./openai-provider-types.js";
import { asRecord } from "../utils/unknown-record.js";

export type ProviderUsageWire =
  | "openai_chat"
  | "openai_responses"
  | "anthropic_messages"
  | "gemini_generate_content";

/** Host-reported usage in the canonical shape. Absent keys were not sent. */
export interface NormalizedProviderUsage {
  /** Total prompt tokens the model processed (uncached + cache reads + cache writes). */
  promptTokens?: number;
  completionTokens?: number;
  /** Prompt tokens served from the provider's prompt cache (subset of `promptTokens`). */
  cachedTokens?: number;
  /** Prompt tokens written to the provider's prompt cache (subset of `promptTokens`). */
  cacheWriteTokens?: number;
  /** Reasoning tokens (subset of `completionTokens`). */
  reasoningTokens?: number;
  /** Finite host `usage.cost` (OpenRouter and similar). */
  costUsd?: number;
}

function count(raw: unknown): number | undefined {
  return typeof raw === "number" && Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : undefined;
}

type Loose<T> = { [K in keyof T]?: T[K] | undefined };

function compact(usage: Loose<NormalizedProviderUsage>): NormalizedProviderUsage {
  const out: NormalizedProviderUsage = {};
  for (const [key, value] of Object.entries(usage) as Array<
    [keyof NormalizedProviderUsage, number | undefined]
  >) {
    if (value !== undefined) out[key] = value;
  }
  return out;
}

function normalizeAnthropic(usage: Record<string, unknown>): NormalizedProviderUsage {
  const uncached = count(usage.input_tokens);
  const cacheRead = count(usage.cache_read_input_tokens);
  const cacheWrite = count(usage.cache_creation_input_tokens);
  // The prompt side is only known when the uncached count is present; the
  // cache counters alone would understate it the same way input_tokens did.
  const promptTokens =
    uncached === undefined ? undefined : uncached + (cacheRead ?? 0) + (cacheWrite ?? 0);
  return compact({
    promptTokens,
    completionTokens: count(usage.output_tokens),
    ...(promptTokens !== undefined ? { cachedTokens: cacheRead, cacheWriteTokens: cacheWrite } : {})
  });
}

function normalizeOpenAiChat(usage: Record<string, unknown>): NormalizedProviderUsage {
  const promptTokens = count(usage.prompt_tokens);
  const details = asRecord(usage.prompt_tokens_details);
  // DeepSeek documents its own hit counter at the top level; some Together
  // models report `cached_tokens` there instead of in the details.
  const cached =
    count(details?.cached_tokens) ??
    count(usage.prompt_cache_hit_tokens) ??
    count(usage.cached_tokens);
  // OpenRouter reports Anthropic-style cache writes in the details; a few
  // proxies pass the Anthropic field through at the top level.
  // SambaNova names it `cache_creation_tokens`, DashScope `cache_creation_input_tokens`.
  const cacheWrite =
    count(details?.cache_write_tokens) ??
    count(details?.cache_creation_tokens) ??
    count(details?.cache_creation_input_tokens) ??
    count(usage.cache_creation_input_tokens);
  const completionDetails = asRecord(usage.completion_tokens_details);
  return compact({
    promptTokens,
    completionTokens: count(usage.completion_tokens),
    cachedTokens:
      cached === undefined || promptTokens === undefined ? cached : Math.min(cached, promptTokens),
    cacheWriteTokens: cacheWrite,
    reasoningTokens: count(completionDetails?.reasoning_tokens),
    costUsd:
      typeof usage.cost === "number" && Number.isFinite(usage.cost) && usage.cost >= 0
        ? usage.cost
        : undefined
  });
}

function normalizeOpenAiResponses(usage: Record<string, unknown>): NormalizedProviderUsage {
  const promptTokens = count(usage.input_tokens);
  const inputDetails = asRecord(usage.input_tokens_details);
  const cached = count(inputDetails?.cached_tokens);
  return compact({
    promptTokens,
    completionTokens: count(usage.output_tokens),
    cachedTokens:
      cached === undefined || promptTokens === undefined ? cached : Math.min(cached, promptTokens),
    // GPT-5.6+ bills cache writes (1.25×); without them the cost is understated.
    cacheWriteTokens: count(inputDetails?.cache_write_tokens),
    reasoningTokens: count(asRecord(usage.output_tokens_details)?.reasoning_tokens),
    costUsd:
      typeof usage.cost === "number" && Number.isFinite(usage.cost) && usage.cost >= 0
        ? usage.cost
        : undefined
  });
}

function normalizeGemini(usage: Record<string, unknown>): NormalizedProviderUsage {
  const promptTokens = count(usage.promptTokenCount);
  const cached = count(usage.cachedContentTokenCount);
  const candidates = count(usage.candidatesTokenCount);
  const thoughts = count(usage.thoughtsTokenCount);
  const completionTokens =
    candidates === undefined && thoughts === undefined
      ? undefined
      : (candidates ?? 0) + (thoughts ?? 0);
  return compact({
    promptTokens,
    completionTokens,
    cachedTokens:
      cached === undefined || promptTokens === undefined ? cached : Math.min(cached, promptTokens),
    reasoningTokens: thoughts
  });
}

/** Normalize a raw `usage` object of `wire` into the canonical shape. */
export function normalizeProviderUsage(
  raw: unknown,
  wire: ProviderUsageWire
): NormalizedProviderUsage {
  const usage = asRecord(raw);
  if (!usage) return {};
  switch (wire) {
    case "anthropic_messages":
      return normalizeAnthropic(usage);
    case "openai_responses":
      return normalizeOpenAiResponses(usage);
    case "openai_chat":
      return normalizeOpenAiChat(usage);
    case "gemini_generate_content":
      return normalizeGemini(usage);
  }
}

/**
 * Report normalized usage to the stream telemetry: the total prompt to
 * `onPromptTokens` (calibration + provider floor) and every reported field to
 * `onProviderUsage` (ledger, cost). A zero prompt is never a real prompt.
 */
export function reportProviderUsage(
  usage: NormalizedProviderUsage,
  telemetry: StreamingTelemetryCallbacks | undefined,
  options: { cacheStats?: boolean } = {}
): void {
  if (!telemetry) return;
  if (usage.promptTokens !== undefined && usage.promptTokens > 0) {
    telemetry.onPromptTokens?.(usage.promptTokens);
    // Wires without their own per-stream cache bookkeeping (Anthropic,
    // Gemini, Responses) report prefill vs reuse here, once per request, in
    // the `onPromptCacheStats` shape: prefilled = whole prompt − cache reads.
    if (options.cacheStats && usage.cachedTokens !== undefined) {
      const cachedTokens = Math.min(usage.cachedTokens, usage.promptTokens);
      telemetry.onPromptCacheStats?.({
        promptTokens: usage.promptTokens - cachedTokens,
        cachedTokens
      });
    }
  }
  if (Object.keys(usage).length > 0) telemetry.onProviderUsage?.(usage);
}

/** Canonical usage → the OpenAI response shape (whole prompt + subset details). */
export function toOpenAiResponseUsage(
  usage: NormalizedProviderUsage
): NonNullable<ChatCompletionResponse["usage"]> {
  const prompt = usage.promptTokens ?? 0;
  const completion = usage.completionTokens ?? 0;
  const details = {
    ...(usage.cachedTokens !== undefined ? { cached_tokens: usage.cachedTokens } : {}),
    ...(usage.cacheWriteTokens !== undefined ? { cache_write_tokens: usage.cacheWriteTokens } : {})
  };
  return {
    prompt_tokens: prompt,
    completion_tokens: completion,
    total_tokens: prompt + completion,
    ...(Object.keys(details).length > 0 ? { prompt_tokens_details: details } : {}),
    ...(usage.reasoningTokens !== undefined
      ? { completion_tokens_details: { reasoning_tokens: usage.reasoningTokens } }
      : {}),
    ...(usage.costUsd !== undefined ? { cost: usage.costUsd } : {})
  };
}
