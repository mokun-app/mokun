import { describe, expect, it } from "vitest";

import { buildNonStreamingToolFallbackChunks } from "./openai-whole-completion.js";
import { serverRunawayReason } from "./server-runaway-stop.js";

describe("serverRunawayReason", () => {
  it("reads the runaway marker on a length finish", () => {
    expect(
      serverRunawayReason({
        finish_reason: "length",
        stop_reason: "runaway: tool call repeated a 64-token window 8 times"
      })
    ).toBe("tool call repeated a 64-token window 8 times");
    expect(
      serverRunawayReason({
        finish_reason: "length",
        stop_reason: "runaway: tool call exceeded 262,144 bytes"
      })
    ).toBe("tool call exceeded 262,144 bytes");
  });

  it("leaves the output limit and vLLM's matched stops alone", () => {
    expect(serverRunawayReason({ finish_reason: "length" })).toBeUndefined();
    expect(serverRunawayReason({ finish_reason: "length", stop_reason: null })).toBeUndefined();
    expect(
      serverRunawayReason({ finish_reason: "stop", stop_reason: "runaway: x" })
    ).toBeUndefined();
    expect(
      serverRunawayReason({ finish_reason: "stop", stop_reason: "</answer>" })
    ).toBeUndefined();
    expect(serverRunawayReason({ finish_reason: "length", stop_reason: 151645 })).toBeUndefined();
    expect(serverRunawayReason(undefined)).toBeUndefined();
  });

  it("survives the non-streaming path's re-packaged final chunk", () => {
    const chunks = buildNonStreamingToolFallbackChunks({
      id: "r1",
      model: "m",
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: null },
          finish_reason: "length",
          stop_reason: "runaway: tool call exceeded 262,144 bytes"
        }
      ]
    });
    expect(serverRunawayReason(chunks.at(-1)?.choices[0])).toBe("tool call exceeded 262,144 bytes");
  });
});
