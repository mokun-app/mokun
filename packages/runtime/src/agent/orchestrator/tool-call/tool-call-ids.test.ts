import { describe, expect, it } from "vitest";

import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import { resolveStructuredToolEnvelope } from "../structured-tool-mode.js";
import { collectToolCallIds, ensureUniqueToolCallIds } from "./tool-call-ids.js";

const call = (id: string, name = "workspace_read") => ({
  id,
  type: "function" as const,
  function: { name, arguments: "{}" }
});

describe("ensureUniqueToolCallIds", () => {
  it("renames a structured id minted again by a later submit", () => {
    const envelope = JSON.stringify({ tool_calls: [{ tool: "workspace_read", arguments: {} }] });
    const first = resolveStructuredToolEnvelope(envelope, 2).toolCalls;
    const history: ProviderMessage[] = [
      { role: "assistant", content: "", tool_calls: first },
      { role: "tool", tool_call_id: first[0]!.id, content: "first output" }
    ];

    const second = resolveStructuredToolEnvelope(envelope, 2).toolCalls;
    expect(second[0]!.id).toBe(first[0]!.id);

    const unique = ensureUniqueToolCallIds(second, collectToolCallIds(history));
    expect(unique[0]!.id).toBe("structured_2_0~1");
    expect(unique[0]!.function).toEqual(second[0]!.function);
  });

  it("leaves unused ids untouched and keeps object identity", () => {
    const calls = [call("call_a"), call("call_b")];
    const out = ensureUniqueToolCallIds(calls, new Set(["call_z"]));
    expect(out[0]).toBe(calls[0]);
    expect(out[1]).toBe(calls[1]);
  });

  it("skips suffixes already taken and separates ids repeated inside one batch", () => {
    const out = ensureUniqueToolCallIds(
      [call("lmstudio_tool_0"), call("lmstudio_tool_0")],
      new Set(["lmstudio_tool_0", "lmstudio_tool_0~1"])
    );
    expect(out.map((c) => c.id)).toEqual(["lmstudio_tool_0~2", "lmstudio_tool_0~3"]);
  });
});
