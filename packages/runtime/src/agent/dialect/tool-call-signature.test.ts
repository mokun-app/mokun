import { describe, expect, it } from "vitest";

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { dedupeToolCallsBySignature } from "./tool-call-signature.js";

function toolCall(id: string, name: string, args: string): ProviderToolCall {
  return {
    id,
    type: "function",
    function: {
      name,
      arguments: args
    }
  };
}

describe("dedupeToolCallsBySignature", () => {
  it("drops exact duplicates regardless of id, keeping the first", () => {
    const calls = dedupeToolCallsBySignature([
      toolCall("x1", "shell_exec", '{"command":"ls"}'),
      toolCall("x2", "shell_exec", '{"command":"ls"}')
    ]);
    expect(calls.map((c) => c.id)).toEqual(["x1"]);
  });

  it("treats argument key order as identical", () => {
    const calls = dedupeToolCallsBySignature([
      toolCall("x1", "create_artifact", '{"path":"deck","content":"hi"}'),
      toolCall("x2", "create_artifact", '{"content":"hi","path":"deck"}')
    ]);
    expect(calls).toHaveLength(1);
  });

  it("preserves same-tool calls with different arguments (parallel work)", () => {
    const calls = dedupeToolCallsBySignature([
      toolCall("x1", "workspace_read", '{"path":"a.ts"}'),
      toolCall("x2", "workspace_read", '{"path":"b.ts"}')
    ]);
    expect(calls.map((c) => c.id)).toEqual(["x1", "x2"]);
  });
});
