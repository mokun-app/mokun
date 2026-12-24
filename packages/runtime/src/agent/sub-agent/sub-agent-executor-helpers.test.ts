import { describe, expect, it } from "vitest";

import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { sanitizeProviderMessageSequence } from "../orchestrator/history/history-message-sanitizer.js";
import { pruneSubAgentMessages } from "./sub-agent-executor-helpers.js";

function turn(index: number): ProviderMessage[] {
  const id = `call_${index}`;
  return [
    {
      role: "assistant",
      tool_calls: [{ id, type: "function", function: { name: "workspace_read", arguments: "{}" } }]
    },
    { role: "tool", tool_call_id: id, content: `result ${index}` }
  ];
}

function conversation(turns: number): ProviderMessage[] {
  return [
    { role: "system", content: "static prompt" },
    { role: "system", content: "dynamic context" },
    { role: "user", content: "task brief" },
    ...Array.from({ length: turns }, (_, index) => turn(index)).flat()
  ];
}

function noticeIndex(messages: ProviderMessage[]): number {
  return messages.findIndex(
    (message) => message.role === "system" && String(message.content).includes("pruned")
  );
}

describe("pruneSubAgentMessages", () => {
  it("never keeps a head that ends on a tool_calls message whose results were cut", () => {
    const messages = conversation(20);
    expect(messages[3]?.tool_calls).toBeDefined();

    const pruned = pruneSubAgentMessages(messages, 4, 8);

    expect(pruned.length).toBeLessThan(messages.length);
    expect(pruned.map((message) => message.role).slice(0, 3)).toEqual(["system", "system", "user"]);
    expect(sanitizeProviderMessageSequence(pruned)).toEqual(pruned);
    expect(pruned[noticeIndex(pruned) - 1]?.role).toBe("user");
  });

  it("keeps a head that already ends on a complete group", () => {
    const messages = conversation(20);

    const pruned = pruneSubAgentMessages(messages, 5, 8);

    expect(pruned.slice(0, 5)).toEqual(messages.slice(0, 5));
    expect(sanitizeProviderMessageSequence(pruned)).toEqual(pruned);
  });

  it("does not start the recent window on a tool result", () => {
    const pruned = pruneSubAgentMessages(conversation(20), 4, 9);

    expect(pruned[noticeIndex(pruned) + 1]?.role).not.toBe("tool");
    expect(sanitizeProviderMessageSequence(pruned)).toEqual(pruned);
  });
});
