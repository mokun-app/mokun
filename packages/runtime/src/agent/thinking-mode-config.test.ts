import { describe, expect, it } from "vitest";

import { normalizeChatThinkingModeForModel } from "../models/chat-thinking-capabilities.js";
import { resolveChatThinkingCapabilities } from "../models/chat-thinking-capabilities.js";
import {
  resolveEffectiveThinkingLevel,
  resolveSessionReasoningEffort,
  resolveTurnThinkingMode,
  appThinkingModeForModel,
  rememberThinkingModeForModel,
  withThinkingPick,
  thinkingConfigForSession,
  thinkingContextMessages
} from "./thinking-mode-config.js";
import { parseDeclaredReasoningLevels } from "../models/lmstudio-reasoning-capabilities.js";

describe("thinkingConfigForSession", () => {
  it("never attaches a token budget when thinking is on", () => {
    expect(thinkingConfigForSession("auto")).not.toHaveProperty("thinkingBudgetTokens");
    expect(thinkingConfigForSession("high")).not.toHaveProperty("thinkingBudgetTokens");
    expect(thinkingConfigForSession("high").enable_thinking).toBe(true);
  });

  it("does not attach a budget when thinking is off", () => {
    expect(thinkingConfigForSession("off")).toEqual({ enable_thinking: false });
    expect(thinkingConfigForSession("fast")).toEqual({ enable_thinking: false });
  });
});

describe("resolveSessionReasoningEffort", () => {
  it("follows the user's setting, never a per-turn thinking flip", () => {
    // Thinking setting on: the configured effort for the whole session.
    expect(
      resolveSessionReasoningEffort({
        thinkingDemoted: false,
        templateThinking: true,
        reasoningEffort: "medium",
        disableEffort: "none"
      })
    ).toBe("medium");
    // Setting "fast"/"off": the disable value, every submit alike.
    expect(
      resolveSessionReasoningEffort({
        thinkingDemoted: true,
        templateThinking: true,
        reasoningEffort: "medium",
        disableEffort: "none"
      })
    ).toBe("none");
    // Non-thinking template, no demotion: nothing to send.
    expect(
      resolveSessionReasoningEffort({
        thinkingDemoted: false,
        templateThinking: false,
        reasoningEffort: "medium"
      })
    ).toBeUndefined();
  });
});

describe("resolveTurnThinkingMode", () => {
  it("follows the app setting unless the chat carries its own", () => {
    expect(resolveTurnThinkingMode({}, "auto")).toBe("auto");
    expect(resolveTurnThinkingMode({ chatThinkingMode: "high" }, "off")).toBe("high");
  });

  it("is clamped to what the model offers, so a stale agent level cannot break a run", () => {
    const asked = resolveTurnThinkingMode({ chatThinkingMode: "no-such-level" }, "auto");
    expect(normalizeChatThinkingModeForModel(asked, "qwen3.6-35b-a3b")).not.toBe("no-such-level");
  });
});

describe("resolveEffectiveThinkingLevel", () => {
  const model = { modelId: "claude-opus-4-1" };
  const caps = resolveChatThinkingCapabilities(model.modelId);

  it("keeps a stored level the model offers", () => {
    const offered = caps.levels[caps.levels.length - 1]?.id as string;
    expect(resolveEffectiveThinkingLevel({}, offered, model)).toBe(offered);
  });

  it("resolves a level the model lacks, or no choice, to the model's default", () => {
    expect(resolveEffectiveThinkingLevel({}, "no-such-level", model)).toBe(caps.defaultLevelId);
    expect(resolveEffectiveThinkingLevel({}, "auto", model)).toBe(caps.defaultLevelId);
  });

  it("lets the chat's own level answer before the app setting", () => {
    const own = caps.levels[0]?.id as string;
    expect(resolveEffectiveThinkingLevel({ chatThinkingMode: own }, "no-such-level", model)).toBe(
      own
    );
  });
});

describe("thinkingContextMessages", () => {
  const declaredOnOff = {
    source: "declared" as const,
    canDisable: true,
    alwaysOn: false,
    supportsEffortLevels: false,
    allowedOptions: ["none", "high"],
    defaultOption: "high"
  };
  const nudge = (requested: "low" | "auto" | "deep" | "off") =>
    thinkingContextMessages(
      resolveEffectiveThinkingLevel({}, requested, {
        modelId: "local/Qwen3.6-35B-A3B-Q8_0",
        discovered: declaredOnOff
      }),
      requested,
      "local/Qwen3.6-35B-A3B-Q8_0"
    ).map((message) => message.content);

  it("asks an on/off model for depth only when depth was asked for", () => {
    // The server names its one "on" level `high`; a low request still runs there.
    expect(nudge("low")).toEqual([]);
    expect(nudge("deep")[0]).toMatch(/^\[THINKING MODE: Deep\].* \/think$/);
    expect(nudge("auto")[0]).toMatch(/^\[THINKING MODE: Deep\]/);
    expect(nudge("off")[0]).toMatch(/^\[THINKING MODE: Off\].* \/no_think$/);
  });

  it("adds no prose to a model whose wire sets the depth", () => {
    for (const [mode, model, provider] of [
      ["max", "deepseek-v4.1-flash", "opencodego"],
      ["high", "deepseek-v4.1-flash", "opencodego"],
      ["off", "deepseek-v4.1-flash", "opencodego"],
      ["xhigh", "gpt-5.5", "openai"]
    ] as const) {
      expect(thinkingContextMessages(mode, mode, model, provider), `${model} ${mode}`).toEqual([]);
    }
  });

  it("takes the depth a server declares over the family's on/off switch", () => {
    const declared = parseDeclaredReasoningLevels({
      reasoning_efforts: ["none", "low", "high", "xhigh"]
    })!;
    const model = "local/Inkling-2-Mini-Q4_K_M";
    expect(thinkingContextMessages("high", "high", model, "custom")).not.toEqual([]);
    expect(thinkingContextMessages("high", "high", model, "custom", declared)).toEqual([]);
  });

  it("keeps the effective level alone deciding when no request is given", () => {
    expect(thinkingContextMessages("high")[0]?.content).toMatch(/Deep/);
    expect(thinkingContextMessages("medium")).toEqual([]);
  });
});

describe("appThinkingModeForModel", () => {
  const deepseek = { modelId: "deepseek-flash", provider: "opencodego" };
  const qwen = { modelId: "local/harbour-35b", provider: "custom:lan" };

  it("gives a model back the level last picked on it, else the app setting", () => {
    const byModel = rememberThinkingModeForModel(undefined, deepseek, "low");
    const settings = { chatThinkingMode: "high" as const, chatThinkingModeByModel: byModel };
    expect(appThinkingModeForModel(settings, deepseek)).toBe("low");
    expect(appThinkingModeForModel(settings, qwen)).toBe("high");
    expect(appThinkingModeForModel({}, qwen)).toBe("auto");
  });

  it("starts a design low whatever the app runs at, until a level is picked for designs", () => {
    const app = {
      chatThinkingMode: "high" as const,
      chatThinkingModeByModel: rememberThinkingModeForModel(undefined, deepseek, "max")
    };
    expect(appThinkingModeForModel(app, deepseek, "design")).toBe("low");

    const picked = withThinkingPick(app, deepseek, "medium", "design");
    expect(appThinkingModeForModel(picked, deepseek, "design")).toBe("medium");
    expect(appThinkingModeForModel(picked, qwen, "design")).toBe("low");
    expect(picked).toMatchObject(app);
  });

  it("leaves the designs' level alone when a chat picks one", () => {
    const picked = withThinkingPick({}, deepseek, "high", "chat");
    expect(picked).toEqual({
      chatThinkingMode: "high",
      chatThinkingModeByModel: { "opencodego|deepseek-flash": "high" }
    });
    expect(appThinkingModeForModel(picked, deepseek, "design")).toBe("low");
  });

  it("replaces a model's earlier pick and keeps the newest picks within the cap", () => {
    let byModel = rememberThinkingModeForModel(undefined, deepseek, "low");
    byModel = rememberThinkingModeForModel(byModel, deepseek, "high");
    expect(byModel).toEqual({ "opencodego|deepseek-flash": "high" });
    for (let index = 0; index < 70; index++) {
      byModel = rememberThinkingModeForModel(byModel, { modelId: `m${index}` }, "low");
    }
    expect(Object.keys(byModel)).toHaveLength(64);
    expect(byModel["|m69"]).toBe("low");
    expect(byModel["opencodego|deepseek-flash"]).toBeUndefined();
  });
});
