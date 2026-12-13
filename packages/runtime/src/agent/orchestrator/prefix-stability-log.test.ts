import { describe, expect, it } from "vitest";
import { PrefixStabilityLog } from "./prefix-stability-log.js";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";

function msg(role: ProviderMessage["role"], content: string): ProviderMessage {
  return { role, content };
}

describe("PrefixStabilityLog", () => {
  it("reports no divergence on a first build", () => {
    const log = new PrefixStabilityLog();
    const messages = [msg("system", "sys"), msg("user", "hi")];
    const result = log.pin(messages, "v0");
    expect(result.divergence).toBeUndefined();
    expect(result.messages).toEqual(messages);
  });

  it("passes a pure append through untouched", () => {
    const log = new PrefixStabilityLog();
    const first = [msg("system", "sys"), msg("user", "hi")];
    log.recordSent(first, "v0");
    const grown = [...first, msg("assistant", "hello"), msg("user", "again")];
    const result = log.pin(grown, "v0");
    expect(result.divergence).toBeUndefined();
    expect(result.messages).toEqual(grown);
  });

  it("pins an in-place rewrite back to the bytes already sent", () => {
    const log = new PrefixStabilityLog();
    log.recordSent([msg("system", "sys"), msg("user", "original"), msg("assistant", "ok")], "v0");
    const rewritten = [
      msg("system", "sys"),
      msg("user", "REWRITTEN BY A PRUNE PASS"),
      msg("assistant", "ok"),
      msg("user", "next turn")
    ];
    const result = log.pin(rewritten, "v0");
    expect(result.messages[1]!.content).toBe("original");
    expect(result.messages[3]!.content).toBe("next turn");
    expect(result.divergence).toEqual({ index: 1, pinnedCount: 1, sentCount: 3 });
  });

  it("notices a rewritten tool_calls array, not just changed text", () => {
    const log = new PrefixStabilityLog();
    const sent: ProviderMessage[] = [
      {
        role: "assistant",
        content: "",
        tool_calls: [{ id: "a", type: "function", function: { name: "read", arguments: "{}" } }]
      }
    ];
    log.recordSent(sent, "v0");
    const changed: ProviderMessage[] = [
      {
        role: "assistant",
        content: "",
        tool_calls: [{ id: "a", type: "function", function: { name: "write", arguments: "{}" } }]
      }
    ];
    const result = log.pin(changed, "v0");
    expect(result.divergence?.index).toBe(0);
    expect(result.messages[0]!.tool_calls?.[0]!.function.name).toBe("read");
  });

  it("does not pin across a structural rewrite", () => {
    const log = new PrefixStabilityLog();
    log.recordSent([msg("system", "sys"), msg("user", "old turn")], "v0");
    const compacted = [msg("system", "sys"), msg("user", "summary of everything")];
    const result = log.pin(compacted, "v1");
    expect(result.divergence).toBeUndefined();
    expect(result.messages[1]!.content).toBe("summary of everything");
  });

  it("forgets a dropped tail instead of resurrecting it", () => {
    const log = new PrefixStabilityLog();
    log.recordSent([msg("system", "sys"), msg("user", "a"), msg("assistant", "b")], "v0");
    log.recordSent([msg("system", "sys"), msg("user", "a")], "v0");
    expect(log.sentCount).toBe(2);
    const next = [msg("system", "sys"), msg("user", "a"), msg("assistant", "different")];
    expect(log.pin(next, "v0").messages[2]!.content).toBe("different");
  });

  it("counts every pinned message, not only the first", () => {
    const log = new PrefixStabilityLog();
    log.recordSent([msg("system", "s"), msg("user", "a"), msg("user", "b")], "v0");
    const result = log.pin([msg("system", "s"), msg("user", "A"), msg("user", "B")], "v0");
    expect(result.divergence).toEqual({ index: 1, pinnedCount: 2, sentCount: 3 });
    expect(result.messages.map((m) => m.content)).toEqual(["s", "a", "b"]);
  });

  it("keeps pinning stable across repeated builds of the same rewrite", () => {
    const log = new PrefixStabilityLog();
    log.recordSent([msg("system", "s"), msg("user", "original")], "v0");
    const rewritten = [msg("system", "s"), msg("user", "rewritten")];
    const first = log.pin(rewritten, "v0");
    log.recordSent(first.messages, "v0");
    const second = log.pin(rewritten, "v0");
    expect(second.messages[1]!.content).toBe("original");
  });

  it("notices an in-place mutation of an already sent message", () => {
    const log = new PrefixStabilityLog();
    const sent: ProviderMessage[] = [
      msg("system", "sys"),
      {
        role: "assistant",
        content: "",
        tool_calls: [{ id: "a", type: "function", function: { name: "read", arguments: "{}" } }]
      }
    ];
    log.recordSent(sent, "v0");
    sent[1]!.tool_calls![0]!.function.arguments = '{"path":"x"}';
    const result = log.pin(sent, "v0");
    expect(result.divergence).toEqual({ index: 1, pinnedCount: 1, sentCount: 2 });
  });

  it("treats a changed key order as a rewrite and a missing optional field as equal", () => {
    const log = new PrefixStabilityLog();
    const sent = [
      { role: "user", content: [{ type: "text", text: "a" }] },
      { role: "tool", content: "r", tool_call_id: "t1" }
    ] as ProviderMessage[];
    log.recordSent(sent, "v0");
    const sameBytes = [
      { role: "user", content: [{ type: "text", text: "a" }], name: undefined },
      { role: "tool", content: "r", tool_call_id: "t1", reasoning_content: undefined }
    ] as unknown as ProviderMessage[];
    expect(log.pin(sameBytes, "v0").divergence).toBeUndefined();
    const reordered = [
      { role: "user", content: [{ text: "a", type: "text" }] },
      { role: "tool", content: "r", tool_call_id: "t1" }
    ] as ProviderMessage[];
    expect(log.pin(reordered, "v0").divergence?.index).toBe(0);
  });
});
