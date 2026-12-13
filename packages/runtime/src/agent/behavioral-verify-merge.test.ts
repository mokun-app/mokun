import { describe, expect, it } from "vitest";

import { buildBehavioralRecipe } from "./behavioral-verify-recipes.js";
import {
  mergeBehavioralVerifyRecipe,
  shouldMergeBehavioralRecipe
} from "./behavioral-verify-merge.js";

describe("shouldMergeBehavioralRecipe", () => {
  it("merges empty or evaluate-only or interaction-only calls", () => {
    expect(
      shouldMergeBehavioralRecipe({
        evaluate: [],
        clicks: [],
        keyboard: [],
        postClickEvaluate: []
      })
    ).toBe(true);
    expect(
      shouldMergeBehavioralRecipe({
        evaluate: [{ expression: "true", label: "ok" }],
        clicks: [],
        keyboard: [],
        postClickEvaluate: []
      })
    ).toBe(true);
    expect(
      shouldMergeBehavioralRecipe({
        evaluate: [],
        clicks: [{ selector: ".level-card" }],
        keyboard: [],
        postClickEvaluate: []
      })
    ).toBe(true);
  });

  it("does not merge when clicks and evaluate are already present (keyboard optional)", () => {
    expect(
      shouldMergeBehavioralRecipe({
        evaluate: [{ expression: "document.querySelector('#hud-lives')", label: "HUD" }],
        clicks: [{ selector: ".level-card[data-level='0']" }],
        keyboard: [],
        postClickEvaluate: []
      })
    ).toBe(false);
  });
});

describe("mergeBehavioralVerifyRecipe", () => {
  it("merges thin DOM recipe clicks and post-interaction page-alive assert", () => {
    const recipe = buildBehavioralRecipe("dom_interactive", { includePrimaryClick: true });
    const merged = mergeBehavioralVerifyRecipe(
      {
        evaluate: [],
        clicks: [],
        keyboard: [],
        postClickEvaluate: []
      },
      recipe
    );

    expect(merged.merged).toBe(true);
    expect(merged.evaluate.map((e) => e.label)).toContain("visible text");
    expect(merged.evaluate.map((e) => e.label)).not.toContain(
      "page still rendered after interaction"
    );
    expect(merged.postClickEvaluate.map((e) => e.label)).toContain(
      "page still rendered after interaction"
    );
    expect(merged.clicks.length).toBeGreaterThan(0);
    expect(merged.keyboard).toEqual([]);
  });

  it("preserves caller keyboard and does not inject recipe keys", () => {
    const recipe = buildBehavioralRecipe("dom_interactive", { includePrimaryClick: true });
    const merged = mergeBehavioralVerifyRecipe(
      {
        evaluate: [],
        clicks: [],
        keyboard: [{ key: "ArrowRight", description: "model-owned" }],
        postClickEvaluate: []
      },
      recipe
    );
    expect(merged.keyboard).toEqual([{ key: "ArrowRight", description: "model-owned" }]);
  });
});
