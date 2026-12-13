import { describe, expect, it } from "vitest";

import {
  canonicalizeThinkingOption,
  mapLegacyThinkingMode,
  resolveThinkingVariants,
  resolveThinkingWireFromLevel
} from "./thinking-variants.js";

describe("canonicalizeThinkingOption", () => {
  it("maps off/false and on/true", () => {
    expect(canonicalizeThinkingOption("OFF")).toBe("off");
    expect(canonicalizeThinkingOption("false")).toBe("off");
    expect(canonicalizeThinkingOption("true")).toBe("on");
  });
});

describe("resolveThinkingVariants", () => {
  it("prefers LM Studio allowed_options order", () => {
    const v = resolveThinkingVariants({
      modelId: "anything",
      discovered: {
        source: "lmstudio",
        canDisable: true,
        alwaysOn: false,
        supportsEffortLevels: true,
        disableEffort: "none",
        allowedOptions: ["off", "low", "medium", "high"]
      }
    });
    expect(v.discovered).toBe(true);
    expect(v.levels.map((l) => l.id)).toEqual(["off", "low", "medium", "high"]);
    expect(v.defaultId).toBe("medium");
  });

  it("uses Anthropic catalog for claude models", () => {
    const v = resolveThinkingVariants({ modelId: "claude-sonnet-4", provider: "anthropic" });
    expect(v.levels.map((l) => l.id)).toEqual(["off", "high", "max"]);
    expect(v.defaultId).toBe("high");
  });

  it("does not offer Off for always-on Fable / Kimi K3 / GLM-5.3", () => {
    expect(
      resolveThinkingVariants({ modelId: "claude-fable-5-1" }).levels.map((l) => l.id)
    ).toEqual(["low", "high", "max"]);
    expect(resolveThinkingVariants({ modelId: "kimi-k3" }).levels.map((l) => l.id)).toEqual([
      "low",
      "high",
      "max"
    ]);
    expect(resolveThinkingVariants({ modelId: "glm-5.3" }).levels[0]?.id).toBe("low");
  });

  it("uses OpenAI effort catalog for gpt-5", () => {
    const v = resolveThinkingVariants({ modelId: "openai/gpt-5" });
    expect(v.levels.map((l) => l.id)).toContain("xhigh");
    expect(v.levels[0]?.id).toBe("none");
  });
});

describe("mapLegacyThinkingMode", () => {
  it("maps fast/deep onto catalog ids", () => {
    const v = resolveThinkingVariants({ modelId: "deepseek-reasoner" });
    expect(mapLegacyThinkingMode("fast", v)).toBe("off");
    expect(mapLegacyThinkingMode("deep", v)).toBe("max");
    expect(mapLegacyThinkingMode("auto", v)).toBe("high");
  });

  it("maps fast to the off-class and deep to the high-class on OpenAI catalogs", () => {
    const v = resolveThinkingVariants({ modelId: "openai/gpt-5" });
    expect(mapLegacyThinkingMode("fast", v)).toBe("none");
    expect(mapLegacyThinkingMode("deep", v)).toBe("xhigh");
  });
});

describe("resolveThinkingWireFromLevel", () => {
  it("maps off to enable_thinking false", () => {
    const v = resolveThinkingVariants({ modelId: "qwen3.6-35b-a3b" });
    expect(resolveThinkingWireFromLevel({ levelId: "off", variants: v })).toEqual({
      enable_thinking: false,
      reasoning_effort: "none"
    });
  });

  it("maps high to reasoning_effort without a token-budget clamp", () => {
    const v = resolveThinkingVariants({ modelId: "deepseek-chat" });
    const wire = resolveThinkingWireFromLevel({ levelId: "high", variants: v });
    expect(wire.enable_thinking).toBe(true);
    expect(wire.reasoning_effort).toBe("high");
    expect(wire).not.toHaveProperty("thinkingBudgetTokens");
  });

  it("thinks at high effort for auto without a token clamp", () => {
    const v = resolveThinkingVariants({ modelId: "unknown-model-xyz" });
    const wire = resolveThinkingWireFromLevel({
      levelId: "auto",
      variants: v
    });
    expect(wire.enable_thinking).toBe(true);
    expect(wire.reasoning_effort).toBe("high");
    expect(wire).not.toHaveProperty("thinkingBudgetTokens");
  });

  it("omits thinking budget clamp for every agent mode", () => {
    const v = resolveThinkingVariants({ modelId: "unknown-model-xyz" });
    for (const levelId of ["auto", "high"]) {
      const wire = resolveThinkingWireFromLevel({ levelId, variants: v });
      expect(wire.enable_thinking).toBe(true);
      expect(wire).not.toHaveProperty("thinkingBudgetTokens");
    }
    expect(resolveThinkingWireFromLevel({ levelId: "auto", variants: v }).reasoning_effort).toBe(
      "high"
    );
  });
});

describe("server-declared thinking levels", () => {
  const declared27b = {
    source: "declared" as const,
    canDisable: true,
    alwaysOn: false,
    supportsEffortLevels: true,
    allowedOptions: ["none", "low", "medium", "xhigh"],
    disableEffort: "none" as const,
    defaultOption: "xhigh",
    aliases: { minimal: "low", high: "xhigh", max: "xhigh" }
  };
  const declared35b = {
    ...declared27b,
    supportsEffortLevels: false,
    allowedOptions: ["none", "high"],
    defaultOption: "high",
    aliases: { low: "high", medium: "high", xhigh: "high" }
  };

  it("offers exactly the declared levels in server order with the server default", () => {
    const v = resolveThinkingVariants({
      modelId: "local/Qwen3.8-27B-Q4_K_M",
      discovered: declared27b
    });
    expect(v.levels.map((l) => l.id)).toEqual(["none", "low", "medium", "xhigh"]);
    expect(v.defaultId).toBe("xhigh");
    const onOff = resolveThinkingVariants({
      modelId: "local/Qwen3.6-35B-A3B",
      discovered: declared35b
    });
    expect(onOff.levels).toEqual([
      { id: "none", label: "Off", labelKey: "off" },
      { id: "high", label: "On", labelKey: "on" }
    ]);
    expect(onOff.defaultId).toBe("high");
    expect(v.levels.map((l) => l.label)).toEqual(["Off", "Low", "Medium", "Extra high"]);
  });

  it("maps stored values through the server's aliases and sends the declared level", () => {
    const v = resolveThinkingVariants({
      modelId: "local/Qwen3.8-27B-Q4_K_M",
      discovered: declared27b
    });
    expect(mapLegacyThinkingMode("max", v)).toBe("xhigh");
    expect(mapLegacyThinkingMode("auto", v)).toBe("xhigh");
    expect(mapLegacyThinkingMode("fast", v)).toBe("none");
    expect(resolveThinkingWireFromLevel({ levelId: "low", variants: v })).toEqual({
      enable_thinking: true,
      reasoning_effort: "low"
    });
    expect(resolveThinkingWireFromLevel({ levelId: "none", variants: v }).enable_thinking).toBe(
      false
    );
    const onOff = resolveThinkingVariants({
      modelId: "local/Qwen3.6-35B-A3B",
      discovered: declared35b
    });
    expect(mapLegacyThinkingMode("medium", onOff)).toBe("high");
  });
});
