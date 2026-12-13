import { describe, expect, it, vi } from "vitest";

import {
  normalizeProviderUsage,
  reportProviderUsage,
  toOpenAiResponseUsage
} from "./provider-usage.js";

describe("provider usage normalization", () => {
  it("OpenAI chat: falls back to DeepSeek's and Together's top-level cache counters", () => {
    expect(
      normalizeProviderUsage(
        { prompt_tokens: 900, completion_tokens: 5, prompt_cache_hit_tokens: 800 },
        "openai_chat"
      ).cachedTokens
    ).toBe(800);
    expect(
      normalizeProviderUsage(
        { prompt_tokens: 900, completion_tokens: 5, cached_tokens: 640 },
        "openai_chat"
      ).cachedTokens
    ).toBe(640);
  });

  it("OpenAI Responses: cache writes are read beside cache reads", () => {
    expect(
      normalizeProviderUsage(
        {
          input_tokens: 2_000,
          output_tokens: 10,
          input_tokens_details: { cached_tokens: 1_500, cache_write_tokens: 400 }
        },
        "openai_responses"
      )
    ).toMatchObject({ promptTokens: 2_000, cachedTokens: 1_500, cacheWriteTokens: 400 });
  });

  it("Anthropic: the prompt is input + cache reads + cache writes", () => {
    expect(
      normalizeProviderUsage(
        {
          input_tokens: 12,
          cache_read_input_tokens: 40_000,
          cache_creation_input_tokens: 1_500,
          output_tokens: 7
        },
        "anthropic_messages"
      )
    ).toEqual({
      promptTokens: 41_512,
      completionTokens: 7,
      cachedTokens: 40_000,
      cacheWriteTokens: 1_500
    });
  });

  it("Anthropic: cache counters without input_tokens never pose as the prompt", () => {
    expect(
      normalizeProviderUsage({ output_tokens: 9, cache_read_input_tokens: 5 }, "anthropic_messages")
    ).toEqual({ completionTokens: 9 });
  });

  it("OpenAI chat: cached tokens stay a subset; reasoning, cache writes and cost are read", () => {
    expect(
      normalizeProviderUsage(
        {
          prompt_tokens: 1_000,
          completion_tokens: 50,
          prompt_tokens_details: { cached_tokens: 800, cache_write_tokens: 100 },
          completion_tokens_details: { reasoning_tokens: 20 },
          cost: 0.01
        },
        "openai_chat"
      )
    ).toEqual({
      promptTokens: 1_000,
      completionTokens: 50,
      cachedTokens: 800,
      cacheWriteTokens: 100,
      reasoningTokens: 20,
      costUsd: 0.01
    });
  });

  it("OpenAI Responses: input/output tokens with cached and reasoning details", () => {
    expect(
      normalizeProviderUsage(
        {
          input_tokens: 2_000,
          input_tokens_details: { cached_tokens: 1_536 },
          output_tokens: 300,
          output_tokens_details: { reasoning_tokens: 128 },
          total_tokens: 2_300
        },
        "openai_responses"
      )
    ).toEqual({
      promptTokens: 2_000,
      completionTokens: 300,
      cachedTokens: 1_536,
      reasoningTokens: 128
    });
  });

  it("reports the total prompt to onPromptTokens and never a zero prompt", () => {
    const onPromptTokens = vi.fn();
    const onProviderUsage = vi.fn();
    reportProviderUsage(
      { promptTokens: 41_512, cachedTokens: 40_000 },
      {
        onPromptTokens,
        onProviderUsage
      }
    );
    reportProviderUsage(
      { promptTokens: 0, completionTokens: 3 },
      { onPromptTokens, onProviderUsage }
    );
    expect(onPromptTokens.mock.calls).toEqual([[41_512]]);
    expect(onProviderUsage).toHaveBeenCalledTimes(2);
  });

  it("renders canonical usage back into the OpenAI response shape", () => {
    expect(
      toOpenAiResponseUsage({ promptTokens: 10, completionTokens: 2, cachedTokens: 4 })
    ).toEqual({
      prompt_tokens: 10,
      completion_tokens: 2,
      total_tokens: 12,
      prompt_tokens_details: { cached_tokens: 4 }
    });
  });
});
