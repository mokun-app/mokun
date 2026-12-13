import { describe, expect, it } from "vitest";
import {
  createSseParseState,
  finishSseStream,
  parseSseEventToChunks
} from "./openai-stream-parser.js";
import type { StreamingTelemetryCallbacks } from "./openai-provider-types.js";

function parseUsagePayload(usage: Record<string, unknown>): {
  reports: Array<{
    promptTokens?: number;
    completionTokens?: number;
    cachedTokens?: number;
    costUsd?: number;
  }>;
} {
  const reports: Array<{
    promptTokens?: number;
    completionTokens?: number;
    cachedTokens?: number;
    costUsd?: number;
  }> = [];
  const telemetry: StreamingTelemetryCallbacks = {
    onProviderUsage: (usageReport) => {
      reports.push(usageReport);
    }
  };
  parseSseEventToChunks("", JSON.stringify({ usage }), createSseParseState(), telemetry);
  return { reports };
}

describe("openai stream parser provider usage honesty", () => {
  it("omits currency when usage.cost is missing or not a finite number", () => {
    expect(parseUsagePayload({ prompt_tokens: 10, completion_tokens: 4 }).reports).toEqual([
      { promptTokens: 10, completionTokens: 4 }
    ]);
    expect(parseUsagePayload({ prompt_tokens: 10, cost: "0.012" }).reports).toEqual([
      { promptTokens: 10 }
    ]);
    expect(parseUsagePayload({ cost: Number.NaN }).reports).toEqual([]);
  });

  it("forwards a finite host cost of 0.012", () => {
    expect(
      parseUsagePayload({ prompt_tokens: 8, completion_tokens: 2, cost: 0.012 }).reports
    ).toEqual([{ promptTokens: 8, completionTokens: 2, costUsd: 0.012 }]);
    expect(parseUsagePayload({ cost: 0 }).reports).toEqual([{ costUsd: 0 }]);
  });

  it("maps Responses usage from response.completed (tokens, cached, reasoning)", () => {
    const reports: unknown[] = [];
    const prompts: number[] = [];
    const telemetry: StreamingTelemetryCallbacks = {
      onProviderUsage: (usage) => reports.push(usage),
      onPromptTokens: (count) => prompts.push(count)
    };
    parseSseEventToChunks(
      "response.completed",
      JSON.stringify({
        type: "response.completed",
        response: {
          usage: {
            input_tokens: 2_000,
            input_tokens_details: { cached_tokens: 1_536 },
            output_tokens: 300,
            output_tokens_details: { reasoning_tokens: 128 }
          }
        }
      }),
      createSseParseState(),
      telemetry
    );
    expect(prompts).toEqual([2_000]);
    expect(reports).toEqual([
      { promptTokens: 2_000, completionTokens: 300, cachedTokens: 1_536, reasoningTokens: 128 }
    ]);
  });
});

describe("prompt cache stats (prefill vs reuse)", () => {
  function cacheStats(payload: Record<string, unknown>) {
    const stats: Array<{ promptTokens: number; cachedTokens: number }> = [];
    const telemetry = {
      onPromptCacheStats: (s: { promptTokens: number; cachedTokens: number }) => stats.push(s)
    };
    const state = createSseParseState();
    parseSseEventToChunks("", JSON.stringify(payload), state, telemetry);
    Array.from(
      finishSseStream({ end: () => [], sawDoneSentinel: true } as never, "", state, telemetry)
    );
    return stats;
  }
  const usage = {
    prompt_tokens: 776,
    completion_tokens: 1,
    prompt_tokens_details: { cached_tokens: 768 }
  };

  it("reads Splash, whose timings.prompt_n is the whole prompt, as 8 prefilled + 768 reused", () => {
    // Measured 2026-10-06 against Splash: prompt_n 776, cache_n 768.
    expect(cacheStats({ choices: [], usage, timings: { prompt_n: 776, cache_n: 768 } })).toEqual([
      { promptTokens: 8, cachedTokens: 768 }
    ]);
  });

  it("reads llama.cpp (timings.prompt_n = prefilled) the same way", () => {
    expect(cacheStats({ choices: [], usage, timings: { prompt_n: 8, cache_n: 768 } })).toEqual([
      { promptTokens: 8, cachedTokens: 768 }
    ]);
  });

  it("falls back to timings when usage has no cached_tokens", () => {
    expect(cacheStats({ choices: [], timings: { prompt_n: 120, cache_n: 880 } })).toEqual([
      { promptTokens: 120, cachedTokens: 880 }
    ]);
  });
});

describe("prompt cache stats on a stream (once per request)", () => {
  it("reports Splash's split finish/usage chunks once, from usage", async () => {
    const stats: Array<{ promptTokens: number; cachedTokens: number }> = [];
    const telemetry = {
      onPromptCacheStats: (s: { promptTokens: number; cachedTokens: number }) => stats.push(s)
    };
    const state = createSseParseState();
    // Measured 2026-10-06: Splash puts timings on the finish chunk, usage on the next.
    parseSseEventToChunks(
      "",
      JSON.stringify({
        choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
        timings: { prompt_n: 504, cache_n: 480 }
      }),
      state,
      telemetry
    );
    parseSseEventToChunks(
      "",
      JSON.stringify({
        choices: [],
        usage: {
          prompt_tokens: 504,
          completion_tokens: 2,
          prompt_tokens_details: { cached_tokens: 480 }
        }
      }),
      state,
      telemetry
    );
    Array.from(
      finishSseStream({ end: () => [], sawDoneSentinel: true } as never, "", state, telemetry)
    );
    expect(stats).toEqual([{ promptTokens: 24, cachedTokens: 480 }]);
  });

  it("falls back to timings at stream end when no usage came", async () => {
    const stats: Array<{ promptTokens: number; cachedTokens: number }> = [];
    const telemetry = {
      onPromptCacheStats: (s: { promptTokens: number; cachedTokens: number }) => stats.push(s)
    };
    const state = createSseParseState();
    parseSseEventToChunks(
      "",
      JSON.stringify({
        choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
        timings: { prompt_n: 8, cache_n: 768 }
      }),
      state,
      telemetry
    );
    expect(stats).toEqual([]);
    Array.from(
      finishSseStream({ end: () => [], sawDoneSentinel: true } as never, "", state, telemetry)
    );
    expect(stats).toEqual([{ promptTokens: 8, cachedTokens: 768 }]);
  });
});

describe("openai stream parser live token ticks", () => {
  it("counts content deltas while non-final chunks carry usage: null", () => {
    const ticks: number[] = [];
    const telemetry: StreamingTelemetryCallbacks = {
      onCompletionTokens: (count) => ticks.push(count)
    };
    const state = createSseParseState();
    const delta = (content: string) =>
      JSON.stringify({ choices: [{ index: 0, delta: { content } }], usage: null });
    parseSseEventToChunks("", delta("Hel"), state, telemetry);
    parseSseEventToChunks("", delta("lo"), state, telemetry);
    expect(ticks).toEqual([1, 1]);
  });
});
