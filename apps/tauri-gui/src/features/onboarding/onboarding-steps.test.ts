import { describe, expect, it } from "vitest";
import { readPersonalization } from "../../domain/personalization.js";
import {
  EMPTY_SUMMARY,
  ONBOARDING_STEPS,
  stepAfter,
  stepBefore,
  stepNumber,
  stepSatisfied
} from "./onboarding-steps.js";

describe("onboarding steps", () => {
  it("runs the six steps in order, bring after model", () => {
    expect([...ONBOARDING_STEPS]).toEqual(["welcome", "model", "bring", "connect", "you", "ready"]);
  });

  it("walks the steps and stops at both ends", () => {
    expect(stepNumber("welcome")).toBe(1);
    expect(stepNumber("ready")).toBe(6);
    expect(stepAfter("welcome")).toBe("model");
    expect(stepAfter("bring")).toBe("connect");
    expect(stepAfter("connect")).toBe("you");
    expect(stepAfter("you")).toBe("ready");
    expect(stepAfter("ready")).toBe("ready");
    expect(stepBefore("connect")).toBe("bring");
    expect(stepBefore("model")).toBe("welcome");
    expect(stepBefore("welcome")).toBe("welcome");
  });
});

describe("stepSatisfied", () => {
  const empty = readPersonalization(null);

  it("moves on while a local model is still downloading", () => {
    const summary = { ...EMPTY_SUMMARY, arrivingModel: "Heron 30B" };
    expect(stepSatisfied("model", summary, empty)).toBe(true);
  });

  it("is unsatisfied until something is chosen on each step", () => {
    for (const step of ["model", "bring", "connect", "you"] as const) {
      expect(stepSatisfied(step, EMPTY_SUMMARY, empty)).toBe(false);
    }
  });

  it("counts a picked model, a kept import, a connector or a flipped tool switch", () => {
    expect(
      stepSatisfied("model", { ...EMPTY_SUMMARY, model: { provider: "p", model: "m" } }, empty)
    ).toBe(true);
    expect(stepSatisfied("connect", { ...EMPTY_SUMMARY, connectors: ["GitHub"] }, empty)).toBe(
      true
    );
    expect(stepSatisfied("connect", { ...EMPTY_SUMMARY, toolsChanged: true }, empty)).toBe(true);
  });

  it("counts any personalization value", () => {
    expect(stepSatisfied("you", EMPTY_SUMMARY, { ...empty, preferredName: "Mara" })).toBe(true);
    expect(stepSatisfied("you", EMPTY_SUMMARY, { ...empty, tone: "warm" })).toBe(true);
    expect(stepSatisfied("you", EMPTY_SUMMARY, { ...empty, aboutUser: "  " })).toBe(false);
  });
});
