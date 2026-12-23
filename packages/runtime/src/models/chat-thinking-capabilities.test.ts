import { describe, expect, it } from "vitest";

import {
  normalizeChatThinkingModeForModel,
  resolveChatThinkingCapabilities
} from "./chat-thinking-capabilities.js";

describe("resolveChatThinkingCapabilities", () => {
  it("disables controls for non-thinking instruct models", () => {
    const caps = resolveChatThinkingCapabilities("Qwen/Qwen3-Coder-30B-A3B-Instruct");
    expect(caps.controllable).toBe(false);
    expect(caps.levels).toEqual([]);
    expect(caps.fastAvailable).toBe(false);
    expect(caps.deepAvailable).toBe(false);
  });

  it("exposes off/on levels for Qwen3.6 thinking models", () => {
    const caps = resolveChatThinkingCapabilities("qwen/qwen3.6-35b-a3b");
    expect(caps.controllable).toBe(true);
    expect(caps.levels.map((l) => l.id)).toEqual(["off", "on"]);
    expect(caps.defaultLevelId).toBe("on");
    expect(caps.fastAvailable).toBe(true);
    expect(caps.autoAvailable).toBe(true);
    expect(caps.deepAvailable).toBe(false);
  });

  it("allows graded levels for gpt-oss", () => {
    const caps = resolveChatThinkingCapabilities("openai/gpt-oss-20b");
    expect(caps.controllable).toBe(true);
    expect(caps.levels.some((l) => l.id === "high")).toBe(true);
    expect(caps.deepAvailable).toBe(true);
    expect(caps.discovered).toBe(false);
  });

  it("prefers a live provider probe over static heuristics", () => {
    const caps = resolveChatThinkingCapabilities("some-unknown-instruct-model", {
      source: "lmstudio",
      canDisable: true,
      alwaysOn: false,
      supportsEffortLevels: false,
      disableEffort: "none",
      allowedOptions: ["off", "on"]
    });
    expect(caps.discovered).toBe(true);
    expect(caps.levels.map((l) => l.id)).toEqual(["off", "on"]);
    expect(caps.fastAvailable).toBe(true);
    expect(caps.deepAvailable).toBe(false);
  });

  it("disables fast/deep when the provider reports reasoning is always on", () => {
    const caps = resolveChatThinkingCapabilities("qwen3.6-35b-a3b", {
      source: "lmstudio",
      canDisable: false,
      alwaysOn: true,
      supportsEffortLevels: false,
      allowedOptions: ["on"]
    });
    expect(caps.levels.map((l) => l.id)).toEqual(["on"]);
    expect(caps.fastAvailable).toBe(false);
    expect(caps.deepAvailable).toBe(false);
    expect(caps.autoAvailable).toBe(true);
  });

  it("exposes DeepSeek effort levels including low/max", () => {
    const caps = resolveChatThinkingCapabilities("deepseek-v4-pro", undefined, "openrouter");
    expect(caps.levels.map((l) => l.id)).toEqual(["off", "low", "high", "max"]);
  });
});

describe("normalizeChatThinkingModeForModel", () => {
  it("maps deep to on on Qwen3.6 (binary catalog)", () => {
    expect(normalizeChatThinkingModeForModel("deep", "qwen3.6-35b-a3b")).toBe("on");
  });

  it("maps fast to off on Qwen3.6", () => {
    expect(normalizeChatThinkingModeForModel("fast", "qwen3.6-35b-a3b")).toBe("off");
  });

  it("clamps to auto on non-thinking models", () => {
    expect(normalizeChatThinkingModeForModel("fast", "qwen3-coder-30b-a3b")).toBe("auto");
  });
});
