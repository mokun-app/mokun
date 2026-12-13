import { describe, expect, it } from "vitest";

import { AnthropicStreamParser } from "./anthropic-stream-parser.js";

const parser = () => new AnthropicStreamParser("claude-fable-5-1", "origin", undefined);

describe("AnthropicStreamParser on malformed events", () => {
  it("skips a tool_use start without a string id or name, and its deltas", () => {
    const p = parser();
    expect(
      p.feed({ type: "content_block_start", index: 0, content_block: { type: "tool_use", id: 4 } })
    ).toEqual([]);
    expect(
      p.feed({
        type: "content_block_delta",
        index: 0,
        delta: { type: "input_json_delta", partial_json: "{}" }
      })
    ).toEqual([]);
  });

  it("skips a text or json delta whose payload is not a string", () => {
    const p = parser();
    p.feed({
      type: "content_block_start",
      index: 1,
      content_block: { type: "tool_use", id: "t1", name: "read" }
    });
    expect(
      p.feed({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: 3 } })
    ).toEqual([]);
    expect(
      p.feed({
        type: "content_block_delta",
        index: 1,
        delta: { type: "input_json_delta", partial_json: { a: 1 } }
      })
    ).toEqual([]);
  });
});
