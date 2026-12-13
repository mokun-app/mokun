import { describe, expect, it } from "vitest";
import type { ModelChoiceRef } from "../../domain/unavailable-models.js";
import {
  modelChoicesOrChecked,
  removePlan,
  successorOf,
  turnOffPlan
} from "./provider-switch-plan.js";

const choices: ModelChoiceRef[] = [
  { provider: "splash", providerLabel: "Splash", model: "qwen4-35b" },
  { provider: "splash", providerLabel: "Splash", model: "qwen3.6" },
  { provider: "anthropic", providerLabel: "Anthropic", model: "sonnet", paused: "needsKey" },
  {
    provider: "openrouter",
    providerLabel: "OpenRouter",
    model: "glm-5.3-flash",
    displayName: "GLM Flash"
  }
];

describe("turnOffPlan", () => {
  it("is free for a model chats do not run on", () => {
    expect(
      turnOffPlan(
        { provider: "splash", model: "qwen3.6" },
        { provider: "splash", model: "qwen4-35b" },
        choices
      )
    ).toEqual({ kind: "free" });
  });

  it("names the first working successor for the live model, skipping paused ones", () => {
    const plan = turnOffPlan(
      { provider: "splash", model: "qwen4-35b" },
      { provider: "splash", model: "qwen4-35b" },
      choices
    );
    expect(plan).toMatchObject({ kind: "switch", successor: { model: "qwen3.6" } });
  });

  it("keeps the only working model on", () => {
    const only = [choices[0]!, choices[2]!];
    expect(
      turnOffPlan(
        { provider: "splash", model: "qwen4-35b" },
        { provider: "splash", model: "qwen4-35b" },
        only
      )
    ).toEqual({ kind: "only" });
  });
});

describe("removePlan", () => {
  const checked = [
    { provider: "splash", model: "qwen4-35b" },
    { provider: "splash", model: "qwen3.6" },
    { provider: "openrouter", model: "glm-5.3-flash" }
  ];

  it("counts the leaving models and names the successor from another provider", () => {
    const plan = removePlan("splash", "splash", choices, checked);
    expect(plan.modelCount).toBe(2);
    expect(plan.successor).toMatchObject({
      provider: "openrouter",
      name: "GLM Flash",
      providerLabel: "OpenRouter"
    });
  });

  it("names no successor for a provider that does not serve chats", () => {
    expect(removePlan("openrouter", "splash", choices, checked).successor).toBeNull();
  });
});

describe("modelChoicesOrChecked", () => {
  it("falls back to the checked models when the runtime sent no list", () => {
    const list = modelChoicesOrChecked(
      null,
      [{ provider: "lmstudio", model: "m", label: "Mine" }],
      () => "LM Studio"
    );
    expect(list).toEqual([
      { provider: "lmstudio", model: "m", providerLabel: "LM Studio", displayName: "Mine" }
    ]);
    expect(successorOf(list, () => false)?.name).toBe("Mine");
  });
});
