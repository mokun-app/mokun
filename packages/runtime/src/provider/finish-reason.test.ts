import { describe, expect, it } from "vitest";
import { StreamAccumulator } from "../agent/dialect/stream-accumulator.js";
import type { ChatCompletionChunk } from "./openai-provider-types.js";
import { AnthropicStreamParser } from "./anthropic-stream-parser.js";
import { fromAnthropicResponse } from "./anthropic-response-wire.js";
import { GeminiStreamParser, fromGeminiResponse } from "./gemini-stream-parser.js";
import {
  createOpenAiResponsesStreamState,
  mapOpenAiResponsesSseEvent,
  parseOpenAiResponsesResponse
} from "./openai-responses-response.js";

function finishOf(chunks: ChatCompletionChunk[]): { reason: string | undefined; detail: unknown } {
  const last = chunks.flatMap((c) => c.choices).filter((c) => c.finish_reason)[0];
  return { reason: last?.finish_reason ?? undefined, detail: last?.stop_reason };
}

function anthropicStream(
  stopReason: string | null | undefined,
  withToolBlock = false
): ChatCompletionChunk[] {
  const parser = new AnthropicStreamParser("claude-test", "https://example.test", undefined);
  const out: ChatCompletionChunk[] = [];
  out.push(...parser.feed({ type: "message_start", message: { usage: { input_tokens: 3 } } }));
  if (withToolBlock) {
    out.push(
      ...parser.feed({
        type: "content_block_start",
        index: 0,
        content_block: { type: "tool_use", id: "toolu_1", name: "read_file" }
      })
    );
  }
  out.push(
    ...parser.feed({
      type: "message_delta",
      delta:
        stopReason === null ? { stop_reason: null } : stopReason ? { stop_reason: stopReason } : {},
      usage: { output_tokens: 9 }
    })
  );
  return out;
}

describe("Anthropic stop_reason mapping", () => {
  it.each([
    ["end_turn", "stop", undefined],
    ["max_tokens", "length", "max_tokens"],
    ["model_context_window_exceeded", "length", "model_context_window_exceeded"],
    ["tool_use", "tool_calls", undefined],
    ["refusal", "content_filter", "refusal"],
    ["pause_turn", "stop", "pause_turn"]
  ])("stream %s -> %s", (stopReason, reason, detail) => {
    expect(finishOf(anthropicStream(stopReason))).toEqual({ reason, detail });
  });

  it("a capped stream with a half-written tool block is truncated, not a tool turn", () => {
    const acc = new StreamAccumulator();
    for (const chunk of anthropicStream("max_tokens", true)) acc.append(chunk);
    expect(acc.isTruncated).toBe(true);
  });

  it("a proxy that omits the stop reason falls back to the tool blocks seen", () => {
    expect(finishOf(anthropicStream(undefined, true)).reason).toBe("tool_calls");
    expect(finishOf(anthropicStream(undefined)).reason).toBe("stop");
  });

  it("a null stop reason is treated like an absent one", () => {
    expect(finishOf(anthropicStream(null, true)).reason).toBe("tool_calls");
    expect(finishOf(anthropicStream(null)).reason).toBe("stop");
  });

  it.each([
    ["max_tokens", "length"],
    ["model_context_window_exceeded", "length"],
    ["end_turn", "stop"],
    ["tool_use", "tool_calls"],
    ["refusal", "content_filter"]
  ])("non-stream %s -> %s", (stopReason, reason) => {
    const response = fromAnthropicResponse(
      { content: [{ type: "text", text: "partial" }], stop_reason: stopReason },
      "claude-test"
    );
    expect(response.choices[0]?.finish_reason).toBe(reason);
  });
});

function geminiFinish(finishReason: string, parts: unknown[] = [{ text: "x" }]) {
  const raw = { candidates: [{ content: { parts }, finishReason }] };
  const parser = new GeminiStreamParser("https://example.test", undefined);
  const streamed = finishOf([...parser.feed(raw), ...parser.end()]);
  const choice = fromGeminiResponse(raw, "gemini-test", "https://example.test").choices[0];
  expect({ reason: choice?.finish_reason, detail: choice?.stop_reason }).toEqual(streamed);
  return streamed;
}

describe("Gemini finishReason mapping", () => {
  it.each([
    ["STOP", "stop", undefined],
    ["MAX_TOKENS", "length", undefined],
    ["SAFETY", "content_filter", "SAFETY"],
    ["RECITATION", "content_filter", "RECITATION"],
    ["PROHIBITED_CONTENT", "content_filter", "PROHIBITED_CONTENT"],
    ["MALFORMED_FUNCTION_CALL", "stop", "MALFORMED_FUNCTION_CALL"]
  ])("%s -> %s on stream and non-stream", (finishReason, reason, detail) => {
    expect(geminiFinish(finishReason)).toEqual({ reason, detail });
  });

  it("a whole function call is a tool turn whatever the cap said", () => {
    const call = { functionCall: { name: "read_file", args: { path: "a.ts" } } };
    expect(geminiFinish("MAX_TOKENS", [call]).reason).toBe("tool_calls");
  });
});

describe("OpenAI Responses terminal mapping", () => {
  const message = {
    type: "message",
    content: [{ type: "output_text", text: "half an ans" }]
  };

  it("non-stream incomplete by output cap is length", () => {
    const response = parseOpenAiResponsesResponse(
      {
        status: "incomplete",
        incomplete_details: { reason: "max_output_tokens" },
        output: [message]
      },
      "gpt-test"
    );
    expect(response.choices[0]?.finish_reason).toBe("length");
    expect(response.choices[0]?.stop_reason).toBe("max_output_tokens");
  });

  it("non-stream incomplete by filter is content_filter", () => {
    const response = parseOpenAiResponsesResponse(
      { status: "incomplete", incomplete_details: { reason: "content_filter" }, output: [] },
      "gpt-test"
    );
    expect(response.choices[0]?.finish_reason).toBe("content_filter");
  });

  it("a refusal part becomes the visible answer", () => {
    const response = parseOpenAiResponsesResponse(
      {
        status: "completed",
        output: [{ type: "message", content: [{ type: "refusal", refusal: "I can't do that." }] }]
      },
      "gpt-test"
    );
    expect(response.choices[0]?.message.content).toBe("I can't do that.");
    expect(response.choices[0]?.finish_reason).toBe("stop");
  });

  it("stream refusal deltas are content; response.incomplete keeps its reason", () => {
    const state = createOpenAiResponsesStreamState();
    const refusal = mapOpenAiResponsesSseEvent("response.refusal.delta", { delta: "No." }, state);
    expect(refusal?.choices[0]?.delta?.content).toBe("No.");
    const incomplete = mapOpenAiResponsesSseEvent(
      "response.incomplete",
      { response: { incomplete_details: { reason: "max_output_tokens" } } },
      state
    );
    expect(incomplete?.choices[0]?.finish_reason).toBe("length");
  });
});

describe("OpenAI Responses argument events keyed by item_id", () => {
  it("routes deltas that carry only item_id to the call announced at output_item.added", () => {
    const state = createOpenAiResponsesStreamState();
    const added = (itemId: string, callId: string) =>
      mapOpenAiResponsesSseEvent(
        "response.output_item.added",
        { item: { type: "function_call", id: itemId, call_id: callId, name: "read_file" } },
        state
      );
    added("fc_a", "call_a");
    added("fc_b", "call_b");
    const delta = (itemId: string, fragment: string) =>
      mapOpenAiResponsesSseEvent(
        "response.function_call_arguments.delta",
        { item_id: itemId, output_index: 0, delta: fragment },
        state
      );
    const first = delta("fc_a", '{"path":');
    const second = delta("fc_b", '{"path":"b.ts"}');
    expect(first?.choices[0]?.delta?.tool_calls?.[0]?.index).toBe(0);
    expect(second?.choices[0]?.delta?.tool_calls?.[0]?.index).toBe(1);
    const done = mapOpenAiResponsesSseEvent(
      "response.function_call_arguments.done",
      { item_id: "fc_a", arguments: '{"path":"a.ts"}' },
      state
    );
    expect(done).toBeUndefined();
  });
});
