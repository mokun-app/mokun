import { describe, expect, it } from "vitest";

import {
  detectHostedThinkingFamily,
  xaiSupportsReasoningEffort
} from "../models/open-model-family-policy.js";
import { applyHostedFamilyThinking } from "./hosted-family-thinking.js";

describe("detectHostedThinkingFamily", () => {
  it("classifies Aug 2026 frontier/open-weight thinking dialects", () => {
    expect(detectHostedThinkingFamily("deepseek-v4-pro")).toBe("deepseek");
    expect(detectHostedThinkingFamily("moonshotai/Kimi-K3")).toBe("kimi-k3");
    expect(detectHostedThinkingFamily("kimi-k2.6")).toBe("kimi-k2");
    expect(detectHostedThinkingFamily("glm-5.3")).toBe("glm-forced");
    expect(detectHostedThinkingFamily("glm-5.2")).toBe("glm-toggle");
    expect(detectHostedThinkingFamily("MiniMax-M3")).toBe("minimax-m3");
    expect(detectHostedThinkingFamily("minimax-m2.5")).toBe("minimax-m2");
    expect(detectHostedThinkingFamily("grok-4.6")).toBe("grok-effort");
    expect(detectHostedThinkingFamily("grok-4.20")).toBe("other");
    expect(detectHostedThinkingFamily("llama-4-maverick")).toBe("other");
  });
});

describe("xaiSupportsReasoningEffort", () => {
  it("accepts grok-4.3 and later except 4.20", () => {
    expect(xaiSupportsReasoningEffort("grok-4.3")).toBe(true);
    expect(xaiSupportsReasoningEffort("grok-4.5")).toBe(true);
    expect(xaiSupportsReasoningEffort("grok-4.6")).toBe(true);
    expect(xaiSupportsReasoningEffort("grok-4")).toBe(false);
    expect(xaiSupportsReasoningEffort("grok-4.20")).toBe(false);
  });
});

describe("applyHostedFamilyThinking", () => {
  it("maps Kimi K3 off/medium onto the official low|high|max vocab", () => {
    const off: Record<string, unknown> = {};
    expect(
      applyHostedFamilyThinking({
        payload: off,
        modelId: "kimi-k3",
        reasoningEffort: "none",
        enableThinking: false,
        allowThinkingField: true,
        allowReasoningObject: false,
        useOpenRouterReasoning: false
      })
    ).toBe("low");
    expect(off.thinking).toBeUndefined();

    const medium: Record<string, unknown> = {};
    expect(
      applyHostedFamilyThinking({
        payload: medium,
        modelId: "kimi-k3",
        reasoningEffort: "medium",
        enableThinking: true,
        allowThinkingField: true,
        allowReasoningObject: false,
        useOpenRouterReasoning: false
      })
    ).toBe("high");
  });

  it("never sends thinking.type disabled on GLM-5.3", () => {
    const body: Record<string, unknown> = {};
    expect(
      applyHostedFamilyThinking({
        payload: body,
        modelId: "glm-5.3",
        reasoningEffort: "none",
        enableThinking: false,
        allowThinkingField: true,
        allowReasoningObject: false,
        useOpenRouterReasoning: false
      })
    ).toBe("low");
    expect(body.thinking).toEqual({ type: "enabled" });
  });

  it("uses MiniMax M3 adaptive/disabled + reasoning_split when the host allows it", () => {
    const on: Record<string, unknown> = {};
    applyHostedFamilyThinking({
      payload: on,
      modelId: "minimax-m3",
      enableThinking: true,
      allowThinkingField: true,
      allowReasoningObject: false,
      useOpenRouterReasoning: false
    });
    expect(on.thinking).toEqual({ type: "adaptive" });
    expect(on.reasoning_split).toBe(true);

    const off: Record<string, unknown> = {};
    applyHostedFamilyThinking({
      payload: off,
      modelId: "minimax-m3",
      enableThinking: false,
      allowThinkingField: true,
      allowReasoningObject: false,
      useOpenRouterReasoning: false
    });
    expect(off.thinking).toEqual({ type: "disabled" });
  });

  it("does not emit thinking on hosts that reject the field", () => {
    const body: Record<string, unknown> = {};
    applyHostedFamilyThinking({
      payload: body,
      modelId: "minimax-m3",
      enableThinking: true,
      allowThinkingField: false,
      allowReasoningObject: false,
      useOpenRouterReasoning: false
    });
    expect(body.thinking).toBeUndefined();
    expect(body.reasoning_split).toBeUndefined();
  });

  it("asks OpenRouter to include the reasoning channel when thinking is on", () => {
    const flash: Record<string, unknown> = { temperature: 0.4 };
    applyHostedFamilyThinking({
      payload: flash,
      modelId: "deepseek/deepseek-v4-flash-0731",
      enableThinking: true,
      allowThinkingField: false,
      allowReasoningObject: true,
      useOpenRouterReasoning: true
    });
    expect(flash.reasoning).toEqual({});
    expect(flash.thinking).toBeUndefined();

    const glm: Record<string, unknown> = {};
    applyHostedFamilyThinking({
      payload: glm,
      modelId: "glm-5.2",
      enableThinking: true,
      allowThinkingField: true,
      allowReasoningObject: true,
      useOpenRouterReasoning: true
    });
    expect(glm.reasoning).toEqual({});
  });
});

describe("Claude behind OpenRouter's reasoning object", () => {
  const route = (
    modelId: string,
    reasoningEffort: Parameters<typeof applyHostedFamilyThinking>[0]["reasoningEffort"],
    enableThinking: boolean,
    router = true
  ) => {
    const payload: Record<string, unknown> = { temperature: 0.2, top_p: 0.9 };
    const wireEffort = applyHostedFamilyThinking({
      payload,
      modelId,
      ...(reasoningEffort ? { reasoningEffort } : {}),
      enableThinking,
      allowThinkingField: false,
      allowReasoningObject: router,
      useOpenRouterReasoning: router
    });
    return { payload, wireEffort };
  };

  it("classifies routed and bare Claude ids", () => {
    expect(detectHostedThinkingFamily("anthropic/claude-opus-5.5")).toBe("claude");
    expect(detectHostedThinkingFamily("claude-3.7-sonnet")).toBe("claude");
  });

  it("sends the requested effort (incl. xhigh/max) and drops sampling overrides", () => {
    for (const effort of ["low", "medium", "high", "xhigh", "max"] as const) {
      const { payload, wireEffort } = route("anthropic/claude-sonnet-5.5", effort, true);
      expect(payload.reasoning).toEqual({ effort });
      expect(payload.temperature).toBeUndefined();
      expect(wireEffort).toBeUndefined();
    }
    expect(route("anthropic/claude-sonnet-4.6", undefined, true).payload.reasoning).toEqual({
      enabled: true
    });
  });

  it("turns thinking off where Claude allows it, else asks for the lowest effort", () => {
    const old = route("anthropic/claude-haiku-4.5", undefined, false).payload;
    expect(old.reasoning).toEqual({ effort: "none" });
    expect(old.temperature).toBe(0.2);
    expect(route("anthropic/claude-opus-5.5", "none", true).payload.reasoning).toEqual({
      effort: "low"
    });
    expect(route("anthropic/claude-fable-5.1", "minimal", true).payload.reasoning).toEqual({
      effort: "low"
    });
    expect(route("anthropic/claude-haiku-4.5", "minimal", true).payload.reasoning).toEqual({
      effort: "minimal"
    });
  });

  it("leaves Claude untouched on hosts without a router reasoning object", () => {
    const { payload } = route("claude-sonnet-5.5", "high", true, false);
    expect(payload.reasoning).toBeUndefined();
    expect(payload.temperature).toBe(0.2);
  });
});

describe("detectHostedThinkingFamily — Claude ids", () => {
  it("reads router, dotted-host and bare spellings as one family", () => {
    for (const id of [
      "anthropic/claude-opus-5.5",
      "claude-sonnet-4-6",
      "us.anthropic.claude-haiku-4-5"
    ]) {
      expect(detectHostedThinkingFamily(id), id).toBe("claude");
    }
    expect(detectHostedThinkingFamily("acme/claudette-7b")).toBe("other");
  });
});
