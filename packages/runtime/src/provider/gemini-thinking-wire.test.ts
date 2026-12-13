import { describe, expect, it } from "vitest";

import { buildGeminiThinkingConfig } from "./gemini-thinking-wire.js";

describe("buildGeminiThinkingConfig", () => {
  it("uses thinkingLevel on Gemini 3 and cannot switch Pro off", () => {
    expect(buildGeminiThinkingConfig({ modelId: "gemini-3-pro-preview" })).toEqual({
      includeThoughts: true
    });
    expect(
      buildGeminiThinkingConfig({ modelId: "gemini-3-pro-preview", reasoningEffort: "medium" })
    ).toEqual({ includeThoughts: true, thinkingLevel: "high" });
    expect(
      buildGeminiThinkingConfig({ modelId: "gemini-3-pro-preview", enableThinking: false })
    ).toEqual({ includeThoughts: false, thinkingLevel: "low" });
    expect(
      buildGeminiThinkingConfig({ modelId: "gemini-3-flash-preview", reasoningEffort: "none" })
    ).toEqual({ includeThoughts: false, thinkingLevel: "minimal" });
    expect(
      buildGeminiThinkingConfig({ modelId: "gemini-3.1-flash", reasoningEffort: "medium" })
    ).toEqual({ includeThoughts: true, thinkingLevel: "medium" });
  });

  it("uses thinkingBudget on Gemini 2.5 with per-tier floors", () => {
    expect(
      buildGeminiThinkingConfig({ modelId: "gemini-2.5-flash", enableThinking: false })
    ).toEqual({ includeThoughts: false, thinkingBudget: 0 });
    expect(buildGeminiThinkingConfig({ modelId: "gemini-2.5-pro", enableThinking: false })).toEqual(
      { includeThoughts: false, thinkingBudget: 128 }
    );
    expect(
      buildGeminiThinkingConfig({ modelId: "models/gemini-2.5-pro", reasoningEffort: "max" })
    ).toEqual({ includeThoughts: true, thinkingBudget: 32_768 });
    expect(
      buildGeminiThinkingConfig({ modelId: "gemini-2.5-flash", thinkingBudget: 999_999 })
    ).toEqual({ includeThoughts: true, thinkingBudget: 24_576 });
  });

  it("sends nothing for non-thinking generations", () => {
    expect(buildGeminiThinkingConfig({ modelId: "gemini-2.0-flash" })).toBeUndefined();
    expect(buildGeminiThinkingConfig({ modelId: "gemma-3-27b-it" })).toBeUndefined();
  });

  it("treats rolling aliases as the current generation", () => {
    const alias = buildGeminiThinkingConfig({ modelId: "gemini-flash-latest" });
    expect(alias).toBeDefined();
    expect(alias).toEqual(buildGeminiThinkingConfig({ modelId: "gemini-3-flash" }));
  });
});

describe("wire bytes per model id", () => {
  const PINNED: Record<string, unknown[]> = {
    "gemini-3-pro-preview": [
      { includeThoughts: false, thinkingLevel: "low" },
      { includeThoughts: true, thinkingLevel: "low" },
      { includeThoughts: true, thinkingLevel: "high" },
      { includeThoughts: true, thinkingLevel: "high" },
      { includeThoughts: true, thinkingLevel: "high" },
      { includeThoughts: true },
      { includeThoughts: false, thinkingLevel: "low" }
    ],
    "gemini-3-flash": [
      { includeThoughts: false, thinkingLevel: "minimal" },
      { includeThoughts: true, thinkingLevel: "low" },
      { includeThoughts: true, thinkingLevel: "medium" },
      { includeThoughts: true, thinkingLevel: "high" },
      { includeThoughts: true, thinkingLevel: "high" },
      { includeThoughts: true },
      { includeThoughts: false, thinkingLevel: "minimal" }
    ],
    "gemini-3.1-flash-lite": [
      { includeThoughts: false, thinkingLevel: "minimal" },
      { includeThoughts: true, thinkingLevel: "low" },
      { includeThoughts: true, thinkingLevel: "medium" },
      { includeThoughts: true, thinkingLevel: "high" },
      { includeThoughts: true, thinkingLevel: "high" },
      { includeThoughts: true },
      { includeThoughts: false, thinkingLevel: "minimal" }
    ],
    "gemini-2.5-pro": [
      { includeThoughts: false, thinkingBudget: 128 },
      { includeThoughts: true, thinkingBudget: 5000 },
      { includeThoughts: true, thinkingBudget: 5000 },
      { includeThoughts: true, thinkingBudget: 5000 },
      { includeThoughts: true, thinkingBudget: 5000 },
      { includeThoughts: true, thinkingBudget: 5000 },
      { includeThoughts: false, thinkingBudget: 128 }
    ],
    "models/gemini-2.5-flash": [
      { includeThoughts: false, thinkingBudget: 0 },
      { includeThoughts: true, thinkingBudget: 5000 },
      { includeThoughts: true, thinkingBudget: 5000 },
      { includeThoughts: true, thinkingBudget: 5000 },
      { includeThoughts: true, thinkingBudget: 5000 },
      { includeThoughts: true, thinkingBudget: 5000 },
      { includeThoughts: false, thinkingBudget: 0 }
    ],
    "gemini-2.5-flash-lite": [
      { includeThoughts: false, thinkingBudget: 0 },
      { includeThoughts: true, thinkingBudget: 5000 },
      { includeThoughts: true, thinkingBudget: 5000 },
      { includeThoughts: true, thinkingBudget: 5000 },
      { includeThoughts: true, thinkingBudget: 5000 },
      { includeThoughts: true, thinkingBudget: 5000 },
      { includeThoughts: false, thinkingBudget: 0 }
    ],
    "gemini-pro-latest": [
      { includeThoughts: false, thinkingLevel: "low" },
      { includeThoughts: true, thinkingLevel: "low" },
      { includeThoughts: true, thinkingLevel: "high" },
      { includeThoughts: true, thinkingLevel: "high" },
      { includeThoughts: true, thinkingLevel: "high" },
      { includeThoughts: true },
      { includeThoughts: false, thinkingLevel: "low" }
    ],
    "gemini-flash-lite-latest": [
      { includeThoughts: false, thinkingLevel: "minimal" },
      { includeThoughts: true, thinkingLevel: "low" },
      { includeThoughts: true, thinkingLevel: "medium" },
      { includeThoughts: true, thinkingLevel: "high" },
      { includeThoughts: true, thinkingLevel: "high" },
      { includeThoughts: true },
      { includeThoughts: false, thinkingLevel: "minimal" }
    ],
    "gemini-2.0-flash": [null, null, null, null, null, null, null],
    "gemma-3-27b-it": [null, null, null, null, null, null, null]
  };
  it.each(Object.entries(PINNED))("%s", (id, want) => {
    const got = (["none", "low", "medium", "high", "max", undefined] as const).map((e) =>
      buildGeminiThinkingConfig({
        modelId: id,
        ...(e ? { reasoningEffort: e } : {}),
        ...(id.includes("2.5") ? { thinkingBudget: 5000 } : {})
      })
    );
    got.push(buildGeminiThinkingConfig({ modelId: id, enableThinking: false }));
    expect(JSON.parse(JSON.stringify(got))).toEqual(want);
  });
});

describe("tier detection", () => {
  it("matches tier tokens, not substrings of other words", () => {
    expect(
      buildGeminiThinkingConfig({ modelId: "gemini-2.5-improved", enableThinking: false })
    ).toEqual({
      includeThoughts: false,
      thinkingBudget: 0
    });
  });
});
