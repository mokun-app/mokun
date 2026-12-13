import { DEFAULT_MAX_CONTEXT_TOKENS } from "@mokun/core";
import { describe, expect, it } from "vitest";

import {
  resolveSkillInjectionTokenBudget,
  SKILL_INJECTION_WINDOW_FRACTION
} from "./skill-injection-budget.js";

describe("resolveSkillInjectionTokenBudget", () => {
  it("scales with a small live window", () => {
    expect(resolveSkillInjectionTokenBudget(32_000, 32_000)).toBe(8_000);
  });

  it("never exceeds the configured ceiling on a large window", () => {
    expect(resolveSkillInjectionTokenBudget(1_000_000, 32_000)).toBe(32_000);
  });

  it("falls back to the default window until discovery", () => {
    const expected = Math.floor(DEFAULT_MAX_CONTEXT_TOKENS * SKILL_INJECTION_WINDOW_FRACTION);
    expect(resolveSkillInjectionTokenBudget(undefined, 32_000)).toBe(expected);
    expect(resolveSkillInjectionTokenBudget(0, 32_000)).toBe(expected);
    expect(resolveSkillInjectionTokenBudget(Number.NaN, 32_000)).toBe(expected);
  });
});
