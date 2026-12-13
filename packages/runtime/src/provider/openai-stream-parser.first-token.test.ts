import { describe, expect, it } from "vitest";

import { createSseParseState, parseSseEventToChunks } from "./openai-stream-parser.js";

function firstTokenCalls(payloads: unknown[]): number {
  const state = createSseParseState();
  let calls = 0;
  for (const payload of payloads) {
    parseSseEventToChunks("", JSON.stringify(payload), state, { onFirstToken: () => calls++ });
  }
  return calls;
}

const delta = (value: Record<string, unknown>) => ({
  id: "c1",
  object: "chat.completion.chunk",
  choices: [{ index: 0, delta: value }]
});

describe("first-token telemetry", () => {
  it("fires once, on the first delta that carries output", () => {
    expect(
      firstTokenCalls([
        delta({ role: "assistant" }),
        delta({ content: "a" }),
        delta({ content: "b" })
      ])
    ).toBe(1);
  });

  it("counts a tool-call delta as the first token", () => {
    expect(
      firstTokenCalls([
        delta({ tool_calls: [{ index: 0, id: "t1", function: { name: "read", arguments: "" } }] })
      ])
    ).toBe(1);
  });
});
