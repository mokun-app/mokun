import { describe, expect, it } from "vitest";

import type { ModelRuntimeProfile } from "./model-runtime-profile.js";
import {
  buildModelFamilySystemHint,
  buildNoThinkPrefillMessage,
  buildProviderReasoningExtensions,
  detectOpenModelFamily
} from "./open-model-family-policy.js";

const profile: ModelRuntimeProfile = {
  idPattern: /test/,
  label: "test",
  maxContextTokens: 262_144,
  recommendedMaxPromptTokens: 131_072,
  toolLoopMaxTokens: 8_192,
  finalMaxTokens: 16_384,
  supportsTools: true,
  supportsVision: false,
  supportsStructuredOutput: true,
  reasoningMode: "thinking",
  nonStreamingTools: true,
  disableReasoningRequestMode: "omit",
  forcedToolMode: false,
  preferredEditFormat: "replace",
  preferStructuredToolCalls: false,
  normalization: "standard",
  steering: "minimal",
  verification: "standard",
  resultRendering: "full",
  intentTracing: "off",
  answerChannelDiscipline: "strict"
};

describe("open model family policy", () => {
  it("detects current open-weight families by common model ids", () => {
    expect(detectOpenModelFamily("Qwen/Qwen3.6-35B-A3B")).toBe("qwen36");
    expect(detectOpenModelFamily("qwen3.8-27b")).toBe("qwen36");
    expect(detectOpenModelFamily("qwen3.5-35b-a3b")).toBe("qwen36");
    expect(detectOpenModelFamily("qwen3-30b-a3b")).toBe("qwen3");
    expect(detectOpenModelFamily("openai/gpt-oss-20b")).toBe("gpt-oss");
    expect(detectOpenModelFamily("google/gemma-4-31B-it")).toBe("gemma4");
    expect(detectOpenModelFamily("mistral-small-4-0-26-03")).toBe("mistral2026");
  });

  it("sends the conventional boolean switches to a template it cannot see", () => {
    for (const modelId of ["qwen3.6-35b-a3b", "gemma-4-31b-it", "sample-reasoner-9b"]) {
      expect(
        buildProviderReasoningExtensions({ modelId, modelProfile: profile, enableThinking: true })
      ).toEqual({
        chat_template_kwargs: { enable_thinking: true, thinking: true, preserve_thinking: true }
      });
      expect(
        buildProviderReasoningExtensions({ modelId, modelProfile: profile, enableThinking: false })
      ).toEqual({ chat_template_kwargs: { enable_thinking: false, thinking: false } });
    }
  });

  it("sends the template plan the server's own template measured instead of any family switch", () => {
    const served = {
      source: "template" as const,
      canDisable: true,
      alwaysOn: false,
      supportsEffortLevels: false,
      allowedOptions: ["none", "on"],
      templateKwargs: { none: { reasoning_effort: "none" }, on: {} }
    };
    expect(
      buildProviderReasoningExtensions({
        modelId: "qwen3.6-35b-a3b",
        modelProfile: profile,
        enableThinking: false,
        served
      })
    ).toEqual({ chat_template_kwargs: { reasoning_effort: "none" } });
    // A level that needs no variable sends no kwargs at all.
    expect(
      buildProviderReasoningExtensions({
        modelId: "qwen3.6-35b-a3b",
        modelProfile: profile,
        enableThinking: true,
        served
      })
    ).toEqual({});
  });

  it("prefills an empty thinking block to force no-think on Qwen families", () => {
    expect(
      buildNoThinkPrefillMessage({ modelId: "qwen3.6-35b-a3b", enableThinking: false })
    ).toEqual({ role: "assistant", content: "<think>\n\n</think>\n\n" });
    expect(buildNoThinkPrefillMessage({ modelId: "qwen3-30b-a3b", enableThinking: false })).toEqual(
      { role: "assistant", content: "<think>\n\n</think>\n\n" }
    );
  });

  it("does not prefill when thinking is enabled or the family is not Qwen", () => {
    expect(
      buildNoThinkPrefillMessage({ modelId: "qwen3.6-35b-a3b", enableThinking: true })
    ).toBeUndefined();
    expect(
      buildNoThinkPrefillMessage({ modelId: "gpt-oss-20b", enableThinking: false })
    ).toBeUndefined();
    expect(
      buildNoThinkPrefillMessage({ modelId: "gemma-4-31b-it", enableThinking: false })
    ).toBeUndefined();
  });

  it("uses gpt-oss system reasoning levels instead of Qwen kwargs", () => {
    expect(
      buildModelFamilySystemHint({
        modelId: "gpt-oss-120b",
        enableThinking: true,
        responseMode: "code"
      })
    ).toBe("Reasoning: high");
    expect(
      buildModelFamilySystemHint({
        modelId: "gpt-oss-20b",
        enableThinking: false,
        responseMode: "chat"
      })
    ).toBe("Reasoning: low");
  });
});
