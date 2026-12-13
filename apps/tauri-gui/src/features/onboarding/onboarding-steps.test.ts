import { describe, expect, it } from "vitest";
import { ONBOARDING_STEPS, stepAfter, stepBefore, stepNumber } from "./onboarding-steps.js";

describe("onboarding steps", () => {
  it("runs the eight steps in order, bring after model", () => {
    expect([...ONBOARDING_STEPS]).toEqual([
      "welcome",
      "model",
      "bring",
      "connectors",
      "tools",
      "style",
      "about",
      "ready"
    ]);
  });

  it("walks the steps and stops at both ends", () => {
    expect(stepNumber("welcome")).toBe(1);
    expect(stepNumber("ready")).toBe(8);
    expect(stepAfter("welcome")).toBe("model");
    expect(stepAfter("model")).toBe("bring");
    expect(stepAfter("bring")).toBe("connectors");
    expect(stepAfter("connectors")).toBe("tools");
    expect(stepAfter("tools")).toBe("style");
    expect(stepAfter("about")).toBe("ready");
    expect(stepAfter("ready")).toBe("ready");
    expect(stepBefore("connectors")).toBe("bring");
    expect(stepBefore("model")).toBe("welcome");
    expect(stepBefore("welcome")).toBe("welcome");
  });
});
