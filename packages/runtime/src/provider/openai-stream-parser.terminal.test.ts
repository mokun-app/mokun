import { describe, expect, it } from "vitest";

import { SseEventStream } from "./sse-event-stream.js";
import {
  createSseParseState,
  finishSseStream,
  parseSseEventToChunks,
  type SseParseState
} from "./openai-stream-parser.js";
import type { ChatCompletionChunk } from "./openai-provider-types.js";

/** Feed a whole body, then apply the end-of-body contract; returns chunks or the error. */
function run(body: string): { chunks: ChatCompletionChunk[]; error?: Error; state: SseParseState } {
  const stream = new SseEventStream();
  const state = createSseParseState();
  const chunks: ChatCompletionChunk[] = [];
  try {
    for (const event of stream.feed(body)) {
      chunks.push(...parseSseEventToChunks(event.eventType, event.payload, state));
    }
    chunks.push(...finishSseStream(stream, "", state));
    return { chunks, state };
  } catch (error) {
    return { chunks, error: error as Error, state };
  }
}

const event = (type: string, payload: unknown) =>
  `event: ${type}\ndata: ${JSON.stringify({ type, ...(payload as object) })}\n\n`;

describe("finishSseStream — Responses terminal events", () => {
  it("Responses: output without response.completed is a lost connection", () => {
    const { error } = run(event("response.output_text.delta", { delta: "half" }));
    expect(error?.name).toBe("ProviderNetworkError");
  });

  it("Responses: response.completed is terminal", () => {
    const { error, state } = run(
      event("response.output_text.delta", { delta: "done" }) +
        event("response.completed", { response: { usage: {} } })
    );
    expect(error).toBeUndefined();
    expect(state.terminal).toBe(true);
  });

  it("Responses: response.incomplete is terminal and maps to a Chat finish reason", () => {
    const capped = run(
      event("response.output_text.delta", { delta: "cut" }) +
        event("response.incomplete", {
          response: { incomplete_details: { reason: "max_output_tokens" } }
        })
    );
    expect(capped.error).toBeUndefined();
    expect(capped.chunks.at(-1)?.choices[0]?.finish_reason).toBe("length");
    const filtered = run(
      event("response.incomplete", {
        response: { incomplete_details: { reason: "content_filter" } }
      })
    );
    expect(filtered.chunks.at(-1)?.choices[0]?.finish_reason).toBe("content_filter");
  });

  it("a [DONE] sentinel without a trailing newline still counts", () => {
    const stream = new SseEventStream();
    const state = createSseParseState();
    for (const e of stream.feed(
      `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "x" } }] })}\n\n`
    )) {
      parseSseEventToChunks(e.eventType, e.payload, state);
    }
    expect(() => [...finishSseStream(stream, "data: [DONE]", state)]).not.toThrow();
    expect(stream.sawDoneSentinel).toBe(true);
  });
});
