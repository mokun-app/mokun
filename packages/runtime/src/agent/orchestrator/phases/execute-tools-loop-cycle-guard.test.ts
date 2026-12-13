import { describe, expect, it } from "vitest";
import { buildLoopWarningAdvisory } from "./execute-tools-loop-cycle-guard.js";

describe("buildLoopWarningAdvisory", () => {
  it("is a structured optimization nudge, never free-form [SYSTEM WARNING:] prose", () => {
    for (const browserOnly of [true, false]) {
      const advisory = buildLoopWarningAdvisory(browserOnly);
      expect(advisory.kind).toBe("advisory");
      expect(advisory.family).toBe("optimization_nudge");
      expect(advisory.requiredNextAction).toBeTruthy();
      expect(advisory.exitCondition).toBeTruthy();
      expect(JSON.stringify(advisory)).not.toContain("[SYSTEM");
    }
  });

  it("keeps the browser-observation case distinct", () => {
    expect(buildLoopWarningAdvisory(true).summary).toMatch(/browser observation/);
    expect(buildLoopWarningAdvisory(false).summary).not.toMatch(/browser/);
  });
});
