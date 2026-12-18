import { describe, expect, it } from "vitest";
import { ONBOARDING_DESIGN_SIZE, onboardingWindowFit } from "./onboarding-window-size.js";

describe("onboardingWindowFit", () => {
  it("keeps the design size on a screen that holds it", () => {
    const fit = onboardingWindowFit({ width: 1920, height: 1080 });
    expect(fit.scale).toBe(1);
    expect(fit.size).toEqual(ONBOARDING_DESIGN_SIZE);
  });

  it("keeps it when the screen is unknown or reports nothing", () => {
    expect(onboardingWindowFit(null).scale).toBe(1);
    expect(onboardingWindowFit({ width: 0, height: 0 }).scale).toBe(1);
  });

  it("shrinks by the tighter side and keeps the aspect ratio", () => {
    const fit = onboardingWindowFit({ width: 1366, height: 600 });
    expect(fit.scale).toBeCloseTo((600 * 0.86) / 680, 6);
    expect(fit.size.width / fit.size.height).toBeCloseTo(1000 / 680, 6);
    expect(fit.size.height).toBeLessThanOrEqual(600 * 0.86 + 1e-9);
  });

  it("shrinks by the width on a narrow screen", () => {
    const fit = onboardingWindowFit({ width: 800, height: 1200 });
    expect(fit.scale).toBeCloseTo(0.688, 6);
    expect(fit.size.width).toBeCloseTo(688, 6);
  });
});
