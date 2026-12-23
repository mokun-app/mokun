import { describe, expect, it } from "vitest";
import {
  buildNoThinkAnchorMessage,
  isNoThinkAnchorMessage,
  needsNoThinkAnchorAfter,
  shouldUseNoThinkAnchor
} from "./no-think-anchor.js";
import { QWEN_NO_THINK_ANCHOR_CONTENT } from "../../models/open-model-family-policy.js";

describe("no-think-anchor (R1)", () => {
  it("detects the Qwen anchor message", () => {
    expect(isNoThinkAnchorMessage(buildNoThinkAnchorMessage())).toBe(true);
    expect(
      isNoThinkAnchorMessage({ role: "assistant", content: "real answer", tool_calls: [] })
    ).toBe(false);
  });

  it("enables anchor only for Qwen families with thinking off", () => {
    expect(
      shouldUseNoThinkAnchor({
        modelId: "qwen3.6-35b-a3b",
        enableThinking: false,
        structuredToolMode: false
      })
    ).toBe(true);
    expect(
      shouldUseNoThinkAnchor({
        modelId: "qwen3.6-35b-a3b",
        enableThinking: true,
        structuredToolMode: false
      })
    ).toBe(false);
    expect(
      shouldUseNoThinkAnchor({
        modelId: "gpt-oss-20b",
        enableThinking: false,
        structuredToolMode: false
      })
    ).toBe(false);
  });

  it("leaves Qwen4 to its own template, which closes the thinking block itself", () => {
    expect(
      shouldUseNoThinkAnchor({
        modelId: "Qwen4-35B-A3B",
        enableThinking: false,
        structuredToolMode: false
      })
    ).toBe(false);
  });

  it("anchors after user or tool messages only", () => {
    expect(needsNoThinkAnchorAfter({ role: "user", content: "hi" })).toBe(true);
    expect(needsNoThinkAnchorAfter({ role: "tool", content: "out", tool_call_id: "1" })).toBe(true);
    expect(needsNoThinkAnchorAfter({ role: "assistant", content: "ok" })).toBe(false);
  });

  it("uses a stable anchor body", () => {
    expect(buildNoThinkAnchorMessage().content).toBe(QWEN_NO_THINK_ANCHOR_CONTENT);
  });
});
