/**
 * Prompt-cache stats of one response — how many prompt tokens the server
 * prefilled and how many it reused — reported once per request through
 * `onPromptCacheStats` (GUI cache %, serving advisor, live-eval prefill meter).
 */

import type { StreamingTelemetryCallbacks } from "./openai-provider-types.js";

/** Per-stream bookkeeping (part of the SSE parse state). */
export interface PromptCacheStreamState {
  /** Prompt-cache stats already reported for this stream (once per request). */
  cacheStatsReported?: boolean;
  /** `timings` seen without usage — reported at stream end unless usage arrives first. */
  pendingTimingsCacheStats?: { promptTokens: number; cachedTokens: number };
}

/**
 * OpenAI-standard prompt-cache reporting: `usage.prompt_tokens_details.cached_tokens`.
 *
 * Returns the same shape llama.cpp's `timings` produces — `promptTokens` is the
 * count actually prefilled, so the cached portion is subtracted out. Returns
 * undefined unless both numbers are present and coherent; a half-reported usage
 * block must not be turned into a fabricated 0% hit rate.
 */
function readOpenAiCachedTokens(
  chunk: unknown
): { promptTokens: number; cachedTokens: number } | undefined {
  const usage = (chunk as { usage?: Record<string, unknown> } | undefined)?.usage;
  if (!usage) return undefined;
  const total = usage.prompt_tokens;
  const details = usage.prompt_tokens_details as { cached_tokens?: unknown } | undefined;
  const cached = details?.cached_tokens;
  if (typeof total !== "number" || typeof cached !== "number") return undefined;
  if (!Number.isFinite(total) || !Number.isFinite(cached) || total <= 0 || cached < 0) {
    return undefined;
  }
  const cachedTokens = Math.min(cached, total);
  return { promptTokens: Math.max(0, total - cachedTokens), cachedTokens };
}

/**
 * Prefill vs reuse of one response: `promptTokens` = tokens actually prefilled.
 *
 * The OpenAI-standard usage (`prompt_tokens` total, `cached_tokens` reused)
 * means the same on every server, so it wins. llama.cpp's `timings` are the
 * fallback: there `prompt_n` is the prefilled part, but Splash reports the
 * whole prompt as `prompt_n` (776 prompt, 768 cached → prompt_n 776) — read as prefill, a 99 % reuse showed as ≤ 50 % in the GUI, the
 * serving advisor and the eval.
 */
export function promptCacheStats(
  chunk: unknown
): { promptTokens: number; cachedTokens: number } | undefined {
  return readOpenAiCachedTokens(chunk) ?? timingsCacheStats(chunk);
}

function timingsCacheStats(
  chunk: unknown
): { promptTokens: number; cachedTokens: number } | undefined {
  const timings = (chunk as { timings?: { prompt_n?: unknown; cache_n?: unknown } } | undefined)
    ?.timings;
  if (!timings || typeof timings.prompt_n !== "number") return undefined;
  return {
    promptTokens: timings.prompt_n,
    cachedTokens: typeof timings.cache_n === "number" ? timings.cache_n : 0
  };
}

/**
 * Streams split the two: Splash sends `timings` on the finish chunk and usage
 * on a later `choices: []` chunk — reported per chunk, one request counted
 * twice, once with the whole prompt as prefill. The first usage wins; `timings`
 * wait for the end of the stream (`finishSseStream`) and stand in only when no
 * usage came.
 */
export function noteStreamCacheStats(
  chunk: unknown,
  state: PromptCacheStreamState,
  telemetry?: StreamingTelemetryCallbacks
): void {
  if (state.cacheStatsReported) return;
  const fromUsage = readOpenAiCachedTokens(chunk);
  if (fromUsage) {
    state.cacheStatsReported = true;
    delete state.pendingTimingsCacheStats;
    telemetry?.onPromptCacheStats?.(fromUsage);
    return;
  }
  const fromTimings = timingsCacheStats(chunk);
  if (fromTimings) state.pendingTimingsCacheStats = fromTimings;
}

/** End of stream: `timings` stand in when no usage came. */
export function flushStreamCacheStats(
  state: PromptCacheStreamState,
  telemetry?: StreamingTelemetryCallbacks
): void {
  if (!state.pendingTimingsCacheStats || state.cacheStatsReported) return;
  state.cacheStatsReported = true;
  telemetry?.onPromptCacheStats?.(state.pendingTimingsCacheStats);
}
