import { describe, expect, it } from "vitest";

import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import {
  DEFAULT_TAIL_TOOL_RESULT_SLIM,
  resolveKeptToolResultIndexes,
  slimTailToolResults
} from "./tool-result-slim.js";

describe("resolveKeptToolResultIndexes", () => {
  it("keeps none when keepRecentResults is 0 (slice(-0) must not keep all)", () => {
    const indexes = [1, 3, 5, 7, 9];
    expect(resolveKeptToolResultIndexes(indexes, 0).size).toBe(0);
    expect(resolveKeptToolResultIndexes(indexes, -1).size).toBe(0);
  });

  it("keeps the newest N tool indexes", () => {
    expect([...resolveKeptToolResultIndexes([1, 3, 5, 7], 2)].sort((a, b) => a - b)).toEqual([
      5, 7
    ]);
  });
});

describe("slimTailToolResults", () => {
  it("slims every oversized tool when keepRecentResults is 0", () => {
    const fat = "path/fixtures/record.md\n" + "y".repeat(20_000);
    const messages: ProviderMessage[] = [
      { role: "tool", tool_call_id: "a", content: fat },
      { role: "tool", tool_call_id: "b", content: fat },
      { role: "tool", tool_call_id: "c", content: fat }
    ];
    const slimmed = slimTailToolResults(messages, {
      ...DEFAULT_TAIL_TOOL_RESULT_SLIM,
      keepRecentResults: 0,
      charLimit: Math.min(
        DEFAULT_TAIL_TOOL_RESULT_SLIM.charLimit,
        DEFAULT_TAIL_TOOL_RESULT_SLIM.excerptChars
      )
    });
    expect(
      slimmed.every((message) => String(message.content).includes("MOKUN TOOL RESULT FOLD"))
    ).toBe(true);
    expect(slimmed.every((message) => String(message.content).length < 8_000)).toBe(true);
  });
});

describe("slimTailToolResults of a goal-ranked excerpt", () => {
  it("keeps every passage's heading instead of cutting the middle", () => {
    const passage = (heading: string) => `## ${heading}\n${"detail ".repeat(60)}`;
    const content = [
      passage("Overview"),
      "[…]",
      passage("Pricing tiers"),
      "[…]",
      passage("Seat limits"),
      "[…]",
      passage("Refund terms"),
      "[…]"
    ].join("\n\n");
    const [slimmed] = slimTailToolResults([{ role: "tool", tool_call_id: "a", content }], {
      ...DEFAULT_TAIL_TOOL_RESULT_SLIM,
      keepRecentResults: 0,
      charLimit: 500
    });
    const text = String(slimmed?.content);
    expect(text).toContain("MOKUN TOOL RESULT FOLD");
    for (const heading of ["Overview", "Pricing tiers", "Seat limits", "Refund terms"]) {
      expect(text).toContain(heading);
    }
  });
});
