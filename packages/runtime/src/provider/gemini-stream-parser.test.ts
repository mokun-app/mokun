import { describe, expect, it, vi } from "vitest";

import { fromGeminiResponse, GeminiStreamParser } from "./gemini-stream-parser.js";
import { geminiHttpError, geminiStreamError } from "./gemini-transport.js";
import { isTransientProviderError } from "./hosted-transport-policy.js";
import { resolveGatewayRetryDelayMs } from "./gateway-retry.js";
import { normalizeProviderUsage } from "./provider-usage.js";
import type { ChatCompletionChunk } from "./openai-provider-types.js";

const ORIGIN = "https://generativelanguage.googleapis.com/v1beta|gemini-3-flash-preview";

function deltas(chunks: ChatCompletionChunk[]) {
  return chunks.map((chunk) => chunk.choices[0]?.delta ?? {});
}

describe("GeminiStreamParser", () => {
  it("maps thought and text parts, signatures and usage", () => {
    const onPromptTokens = vi.fn();
    const onProviderUsage = vi.fn();
    const parser = new GeminiStreamParser(ORIGIN, { onPromptTokens, onProviderUsage });
    const first = parser.feed({
      responseId: "r1",
      candidates: [{ content: { role: "model", parts: [{ text: "Plan", thought: true }] } }],
      usageMetadata: { promptTokenCount: 100 }
    });
    const second = parser.feed({
      responseId: "r1",
      candidates: [
        {
          content: { role: "model", parts: [{ text: "Hi" }, { text: "", thoughtSignature: "S1" }] },
          finishReason: "STOP"
        }
      ],
      usageMetadata: {
        promptTokenCount: 100,
        cachedContentTokenCount: 60,
        candidatesTokenCount: 5,
        thoughtsTokenCount: 20,
        totalTokenCount: 125
      }
    });
    expect(deltas(first)).toEqual([{ reasoning_content: "Plan" }]);
    expect(deltas(second)).toEqual([{ content: "Hi" }]);
    expect(parser.messageFinished).toBe(true);
    const end = parser.end();
    const continuation = end[0]?.choices[0]?.delta?.continuation;
    expect(continuation).toEqual([
      { wire: "gemini-parts", origin: ORIGIN, items: [{ text: "Hi", thoughtSignature: "S1" }] }
    ]);
    expect(end.at(-1)?.choices[0]?.finish_reason).toBe("stop");
    expect(onPromptTokens).toHaveBeenCalledOnce();
    expect(onPromptTokens).toHaveBeenCalledWith(100);
    expect(onProviderUsage).toHaveBeenCalledWith({
      promptTokens: 100,
      completionTokens: 25,
      cachedTokens: 60,
      reasoningTokens: 20
    });
  });

  it("emits complete tool calls with deterministic ids and a tool_calls finish", () => {
    const run = () => {
      const parser = new GeminiStreamParser(ORIGIN, undefined);
      const chunks = parser.feed({
        responseId: "resp-9",
        candidates: [
          {
            content: {
              parts: [
                { functionCall: { name: "read", args: { p: "a" } }, thoughtSignature: "SC" },
                { functionCall: { name: "read", args: { p: "b" } } }
              ]
            },
            finishReason: "STOP"
          }
        ]
      });
      return [...chunks, ...parser.end()];
    };
    const chunks = run();
    const calls = deltas(chunks).flatMap((delta) => delta.tool_calls ?? []);
    expect(calls.map((call) => call.index)).toEqual([0, 1]);
    expect(calls[0]!.function).toEqual({ name: "read", arguments: '{"p":"a"}' });
    expect(calls[0]!.id).toBe(deltas(run()).flatMap((d) => d.tool_calls ?? [])[0]!.id);
    expect(calls[0]!.id).not.toBe(calls[1]!.id);
    expect(chunks.at(-1)?.choices[0]?.finish_reason).toBe("tool_calls");
    const items = chunks.find((c) => c.choices[0]?.delta?.continuation)?.choices[0]?.delta
      ?.continuation?.[0]?.items;
    expect(items).toEqual([
      { functionCallRef: calls[0]!.id, thoughtSignature: "SC" },
      { functionCallRef: calls[1]!.id }
    ]);
  });

  it("keeps a native function call id", () => {
    const parser = new GeminiStreamParser(ORIGIN, undefined);
    const chunks = parser.feed({
      candidates: [{ content: { parts: [{ functionCall: { id: "fc-1", name: "x", args: {} } }] } }]
    });
    expect(deltas(chunks)[0]!.tool_calls?.[0]?.id).toBe("fc-1");
  });

  it("maps MAX_TOKENS to length and reports nothing finished without a finishReason", () => {
    const parser = new GeminiStreamParser(ORIGIN, undefined);
    parser.feed({ candidates: [{ content: { parts: [{ text: "partial" }] } }] });
    expect(parser.messageFinished).toBe(false);
    parser.feed({ candidates: [{ content: { parts: [] }, finishReason: "MAX_TOKENS" }] });
    expect(parser.end().at(-1)?.choices[0]?.finish_reason).toBe("length");
  });

  it("throws on an in-stream error chunk and on a blocked prompt", () => {
    const parser = new GeminiStreamParser(ORIGIN, undefined);
    expect(() =>
      parser.feed({ error: { code: 503, status: "UNAVAILABLE", message: "overloaded" } })
    ).toThrow(/UNAVAILABLE 503/);
    expect(() => parser.feed({ promptFeedback: { blockReason: "SAFETY" } })).toThrow(/SAFETY/);
  });
});

describe("fromGeminiResponse", () => {
  it("parses a non-streaming response into the OpenAI shape", () => {
    const response = fromGeminiResponse(
      {
        responseId: "r2",
        candidates: [
          {
            content: {
              parts: [{ text: "think", thought: true, thoughtSignature: "TS" }, { text: "answer" }]
            },
            finishReason: "STOP"
          }
        ],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 2, thoughtsTokenCount: 3 }
      },
      "gemini-2.5-pro",
      ORIGIN
    );
    const message = response.choices[0]!.message;
    expect(message.content).toBe("answer");
    expect(message.reasoning_content).toBe("think");
    expect(message.continuation?.[0]?.items).toEqual([
      { text: "think", thought: true, thoughtSignature: "TS" },
      { text: "answer" }
    ]);
    expect(response.usage).toEqual({
      prompt_tokens: 10,
      completion_tokens: 5,
      total_tokens: 15,
      completion_tokens_details: { reasoning_tokens: 3 }
    });
  });
});

describe("Gemini usage normalization", () => {
  it("counts thoughts as completion and caps cached tokens at the prompt", () => {
    expect(
      normalizeProviderUsage(
        { promptTokenCount: 50, cachedContentTokenCount: 80, candidatesTokenCount: 4 },
        "gemini_generate_content"
      )
    ).toEqual({ promptTokens: 50, completionTokens: 4, cachedTokens: 50 });
  });
});

describe("Gemini error classification", () => {
  it("classifies transient stream errors as transport-class", () => {
    expect(isTransientProviderError(geminiStreamError({ code: 503, status: "UNAVAILABLE" }))).toBe(
      true
    );
    expect(isTransientProviderError(geminiStreamError({ code: 429 }))).toBe(true);
    expect(
      isTransientProviderError(geminiStreamError({ code: 400, status: "INVALID_ARGUMENT" }))
    ).toBe(false);
  });

  it("lifts RetryInfo.retryDelay into the shared Retry-After path", () => {
    const body = JSON.stringify({
      error: {
        code: 429,
        status: "RESOURCE_EXHAUSTED",
        details: [
          { "@type": "type.googleapis.com/google.rpc.QuotaFailure" },
          { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "7s" }
        ]
      }
    });
    expect(
      geminiHttpError(429, "not json", "{}").providerHeaders?.["retry-after-ms"]
    ).toBeUndefined();
    expect(geminiHttpError(429, body, "{}").providerHeaders?.["retry-after-ms"]).toBe("7000");
    const error = geminiHttpError(429, body, "{}");
    expect(error.status).toBe(429);
    expect(isTransientProviderError(error)).toBe(true);
    expect(resolveGatewayRetryDelayMs({ error, attempt: 1, baseDelayMs: 1 })).toBe(7000);
    expect(isTransientProviderError(geminiHttpError(400, "{}", "{}"))).toBe(false);
  });
});
