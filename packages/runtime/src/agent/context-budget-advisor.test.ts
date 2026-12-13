import { describe, expect, it } from "vitest";
import {
  buildContextBudgetNudge,
  contextUsageLevel,
  renderContextBudget
} from "./context-budget-advisor.js";

describe("contextUsageLevel", () => {
  it("is normal below the targeted tier and when the window is unknown", () => {
    expect(contextUsageLevel(7_499, 10_000)).toBe("normal");
    expect(contextUsageLevel(0, 10_000)).toBe("normal");
    expect(contextUsageLevel(5_000, 0)).toBe("normal");
  });

  it("turns elevated at the model's targeted tier and critical at its wrap-up tier", () => {
    expect(contextUsageLevel(7_500, 10_000)).toBe("elevated");
    expect(contextUsageLevel(8_499, 10_000)).toBe("elevated");
    expect(contextUsageLevel(8_500, 10_000)).toBe("critical");
    expect(contextUsageLevel(30_000, 10_000)).toBe("critical");
  });

  it("flips on the same ratios as the nudges the model receives", () => {
    const tierAt = (used: number) =>
      buildContextBudgetNudge({ estimatedTokens: used, budgetTokens: 10_000 })?.tier ?? 0;
    expect([tierAt(5_999), tierAt(6_000), tierAt(7_500), tierAt(8_500)]).toEqual([0, 60, 75, 85]);
    expect(contextUsageLevel(7_500, 10_000)).not.toBe(contextUsageLevel(7_499, 10_000));
    expect(contextUsageLevel(8_500, 10_000)).not.toBe(contextUsageLevel(8_499, 10_000));
  });
});

describe("renderContextBudget", () => {
  it("writes the budget with locale-independent digits", () => {
    const saved = Number.prototype.toLocaleString;
    Number.prototype.toLocaleString = function (
      locales?: Intl.LocalesArgument,
      options?: Intl.NumberFormatOptions
    ) {
      return saved.call(this, locales ?? "de-DE", options);
    };
    try {
      const nudge = buildContextBudgetNudge({ estimatedTokens: 26_880, budgetTokens: 32_000 });
      expect(nudge?.message).toContain("[CONTEXT BUDGET — 84% of ~32,000 tokens]");
      expect(nudge).toMatchObject({ tier: 75, pct: 84, budgetTokens: 32_000 });
      expect(renderContextBudget(85, 90, 1_234_567, "verbose")).toContain("~1,234,567 tokens");
    } finally {
      Number.prototype.toLocaleString = saved;
    }
  });
});

describe("the wrap-up tier and compaction", () => {
  const at = (compactionAvailable: boolean) =>
    buildContextBudgetNudge({ estimatedTokens: 8_700, budgetTokens: 10_000, compactionAvailable })
      ?.message ?? "";

  it("does not ask to finish while compaction can still run", () => {
    const text = at(true);
    expect(text).toContain("[CONTEXT BUDGET — 87% of ~10,000 tokens]");
    expect(text).toContain("compacted automatically");
    expect(text).not.toMatch(/final answer|Finish the step/);
  });

  it("asks to converge once compaction is spent", () => {
    expect(at(false)).toContain("give a concise final answer");
  });

  it("assumes compaction is available when the caller does not say", () => {
    const text = buildContextBudgetNudge({ estimatedTokens: 8_700, budgetTokens: 10_000 })?.message;
    expect(text).toBe(at(true));
  });
});
