import { describe, expect, it } from "vitest";

import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import type { HistoryCompactionHost } from "./history-compaction-window.js";
import { dropIntermediateMessages } from "./history-compaction-commit.js";
import { hostStub } from "../host-stub-test-support.js";

function makeHost(messages: ProviderMessage[]): HistoryCompactionHost {
  return hostStub<HistoryCompactionHost>({
    messages,
    payloadShrinkBackup: null,
    stickyCompactionSummary: null,
    messageVersion: 0,
    historyStructureVersion: 0,
    cachedRequestMessages: undefined,
    optimizationCheckpoint: null,
    lastProviderPromptTokens: 1234,
    tokensAtLastStructuralCompaction: undefined,
    notifyContextRemoved: () => {}
  });
}

function toolLoop(count: number): ProviderMessage[] {
  return Array.from({ length: count }, (_, index) => ({
    role: "assistant" as const,
    content: `step ${index}`
  }));
}

describe("drop-based compaction recovery", () => {
  it("re-seats the active brief when the kept tail is all tool loop", () => {
    const brief: ProviderMessage = { role: "user", content: "Port the invoice parser to Rust." };
    const host = makeHost([brief, ...toolLoop(40)]);

    dropIntermediateMessages(host, new Set(host.messages), 12);

    expect(host.messages[0]!.role).toBe("system");
    expect(host.messages[1]).toBe(brief);
    expect(host.messages.filter((message) => message.role === "user")).toEqual([brief]);
    expect(host.messages).toHaveLength(1 + 1 + 12);
  });

  it("does not re-seat an older brief when a newer user turn arrived during compaction", () => {
    const brief: ProviderMessage = { role: "user", content: "Port the invoice parser to Rust." };
    const before = [brief, ...toolLoop(40)];
    const host = makeHost(before);
    const steer: ProviderMessage = { role: "user", content: "Also keep the CLI flags." };
    host.messages = [...before, steer];

    dropIntermediateMessages(host, new Set(before), 12);

    expect(host.messages.filter((message) => message.role === "user")).toEqual([steer]);
  });

  it("keeps the owner of tool results the kept window opens on", () => {
    const owner: ProviderMessage = {
      role: "assistant",
      content: "",
      tool_calls: [
        { id: "a", type: "function", function: { name: "workspace_read", arguments: "{}" } },
        { id: "b", type: "function", function: { name: "workspace_read", arguments: "{}" } }
      ]
    };
    const host = makeHost([
      { role: "user", content: "Summarize the two notes." },
      ...toolLoop(20),
      owner,
      { role: "tool", tool_call_id: "a", content: "note a" },
      { role: "tool", tool_call_id: "b", content: "note b" },
      ...toolLoop(11)
    ]);

    dropIntermediateMessages(host, new Set(host.messages), 12);

    const firstTool = host.messages.findIndex((message) => message.role === "tool");
    const leading = host.messages[firstTool - 1]!;
    expect(leading.role).toBe("assistant");
    expect(leading.tool_calls?.map((call) => call.id)).toEqual(["b"]);
  });
});
