import { describe, expect, it } from "vitest";

import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import { hasToolPairingViolation } from "../../../provider/openai-request-validate.js";
import { HistoryPrefixGuard } from "./history-prefix-guard.js";

function toolCall(id: string, name: string): NonNullable<ProviderMessage["tool_calls"]>[0] {
  return { id, type: "function", function: { name, arguments: "{}" } };
}

const guardInputs = {
  structureVersion: 1,
  attachmentKey: ""
} as const;

describe("HistoryPrefixGuard", () => {
  it("pins unsanctioned rewrites", () => {
    const guard = new HistoryPrefixGuard();
    guard.apply(
      [
        { role: "system", content: "head" },
        { role: "user", content: "hello" }
      ],
      {
        structureVersion: 1,
        attachmentKey: ""
      }
    );
    const pinned = guard.apply(
      [
        { role: "system", content: "head-REWRITTEN" },
        { role: "user", content: "hello" },
        { role: "assistant", content: "ok" }
      ],
      {
        structureVersion: 1,
        attachmentKey: ""
      }
    );
    expect(pinned.divergence).toBeDefined();
    expect(pinned.messages[0]?.content).toBe("head");
    expect(pinned.messages[2]?.content).toBe("ok");
  });

  it("pins a tool-body rewrite that keeps pairing intact", () => {
    const guard = new HistoryPrefixGuard();
    const served: ProviderMessage[] = [
      { role: "user", content: "q" },
      { role: "assistant", content: "", tool_calls: [toolCall("t1", "web_search")] },
      { role: "tool", tool_call_id: "t1", content: "FULL-RESULT-BODY" }
    ];
    guard.apply(served, guardInputs);

    const pinned = guard.apply(
      [served[0]!, served[1]!, { role: "tool", tool_call_id: "t1", content: "slim" }],
      guardInputs
    );

    expect(pinned.divergence).toBeDefined();
    expect(pinned.messages[2]?.content).toBe("FULL-RESULT-BODY");
    expect(hasToolPairingViolation(pinned.messages)).toBe(false);
  });

  it("stands down when an index pin would orphan the next tool result", () => {
    const guard = new HistoryPrefixGuard();
    // Session-shaped prefix: 6 sent messages, last slot is a system notice.
    const served: ProviderMessage[] = [
      { role: "user", content: "dashboard" },
      {
        role: "assistant",
        content: "searching",
        tool_calls: [toolCall("search-de", "web_search"), toolCall("search-en", "web_search")]
      },
      { role: "tool", tool_call_id: "search-de", content: "[]" },
      { role: "tool", tool_call_id: "search-en", content: "[bundesliga]" },
      { role: "system", content: "notice-a" },
      { role: "system", content: "notice-b" }
    ];
    guard.apply(served, guardInputs);

    // Incoming dropped notice-b so the next assistant slides into index 5.
    // Pinning notice-b back would overwrite that assistant and orphan fetch-1.
    const incoming: ProviderMessage[] = [
      served[0]!,
      served[1]!,
      served[2]!,
      served[3]!,
      served[4]!,
      {
        role: "assistant",
        content: "",
        tool_calls: [toolCall("fetch-1", "web_fetch")]
      },
      { role: "tool", tool_call_id: "fetch-1", content: "# table" }
    ];

    const result = guard.apply(incoming, guardInputs);

    expect(result.divergence).toBeDefined();
    expect(result.divergence).toMatchObject({ index: 5, pinnedCount: 1, sentCount: 6 });
    expect(hasToolPairingViolation(result.messages)).toBe(false);
    expect(
      result.messages.some(
        (message) =>
          message.role === "assistant" && message.tool_calls?.some((c) => c.id === "fetch-1")
      )
    ).toBe(true);
    expect(
      result.messages.some(
        (message) => message.role === "tool" && message.tool_call_id === "fetch-1"
      )
    ).toBe(true);

    // New baseline is the valid incoming view — a later rewrite must not
    // resurrect notice-b over the fetch assistant.
    const followUp = guard.apply(
      [...incoming, { role: "assistant", content: "dashboard ready" }],
      guardInputs
    );
    expect(hasToolPairingViolation(followUp.messages)).toBe(false);
    expect(followUp.messages[5]?.role).toBe("assistant");
  });

  it("stands down a tool demotion", () => {
    const guard = new HistoryPrefixGuard();
    guard.apply(
      [
        { role: "system", content: "head" },
        { role: "tool", tool_call_id: "t1", content: "full-body-aaaaaaaa" }
      ],
      guardInputs
    );

    const incoming: ProviderMessage[] = [
      { role: "system", content: "head" },
      {
        role: "system",
        content: "Internal prior tool output (t1) retained for context.\nslimmed"
      },
      { role: "user", content: "next" }
    ];
    const result = guard.apply(incoming, guardInputs);

    expect(result.divergence).toBeDefined();
    expect(result.messages[1]?.role).toBe("system");
    expect(result.messages[2]?.content).toBe("next");
    expect(hasToolPairingViolation(result.messages)).toBe(false);
  });
});
