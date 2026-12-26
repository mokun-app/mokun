import { describe, expect, it } from "vitest";

import { fromAnthropicResponse } from "./anthropic-response-wire.js";

describe("fromAnthropicResponse on a malformed body", () => {
  it("ignores a non-array content and non-object blocks", () => {
    expect(
      fromAnthropicResponse({ content: "oops", id: 5 }, "claude-fable-5-1").choices[0]!.message
        .content
    ).toBeNull();
    const mixed = fromAnthropicResponse(
      { content: [null, "x", { type: "text", text: "fine" }] },
      "claude-fable-5-1"
    );
    expect(mixed.choices[0]!.message.content).toBe("fine");
  });
});
