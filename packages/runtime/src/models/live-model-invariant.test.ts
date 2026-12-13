import { describe, expect, it } from "vitest";

import { liveModelCorrection, modelChoiceSuccessor } from "./live-model-invariant.js";
import type { ModelChoice } from "./model-choices.js";

const choice = (provider: string, model: string, paused?: ModelChoice["paused"]): ModelChoice => ({
  provider,
  providerLabel: provider,
  model,
  ...(paused ? { paused } : {})
});

const choices = [
  choice("openai", "gpt-test", "keyRejected"),
  choice("ollama", "llama3.2"),
  choice("custom:studio", "qwen-27b")
];

describe("modelChoiceSuccessor", () => {
  it("is the first unpaused choice that is not the removed one", () => {
    expect(modelChoiceSuccessor(choices, { provider: "ollama", model: "llama3.2" })).toEqual(
      choices[2]
    );
    expect(modelChoiceSuccessor(choices, { provider: "custom:studio", model: "qwen-27b" })).toEqual(
      choices[1]
    );
  });

  it("is null when every other choice is paused", () => {
    expect(
      modelChoiceSuccessor([choices[0]!, choices[1]!], { provider: "ollama", model: "llama3.2" })
    ).toBeNull();
  });
});

describe("liveModelCorrection", () => {
  it("leaves a live model that chats can run", () => {
    expect(
      liveModelCorrection({
        checkedCount: 3,
        live: { provider: "custom:studio", model: "qwen-27b" },
        choices
      })
    ).toBeNull();
  });

  it("moves a live model that is paused, unchecked or removed to the first unpaused choice", () => {
    for (const live of [
      { provider: "openai", model: "gpt-test" },
      { provider: "ollama", model: "unchecked-model" },
      { provider: "", model: "" }
    ]) {
      expect(liveModelCorrection({ checkedCount: 3, live, choices })).toEqual({
        provider: "ollama",
        model: "llama3.2"
      });
    }
  });

  it("does nothing while no model is checked or no choice is pickable", () => {
    const live = { provider: "openai", model: "gpt-test" };
    expect(liveModelCorrection({ checkedCount: 0, live, choices: [] })).toBeNull();
    expect(liveModelCorrection({ checkedCount: 1, live, choices: [choices[0]!] })).toBeNull();
  });
});
