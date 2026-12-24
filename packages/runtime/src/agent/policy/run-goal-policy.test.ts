import { describe, expect, it } from "vitest";

import { evaluateRunGoalOverride } from "./run-goal-policy.js";

describe("evaluateRunGoalOverride", () => {
  it("applies a change in either direction directly", () => {
    expect(
      evaluateRunGoalOverride({ current: "change", requested: "investigate", overrideCount: 0 })
    ).toEqual({ status: "apply", goal: "investigate" });
    expect(
      evaluateRunGoalOverride({ current: "investigate", requested: "change", overrideCount: 0 })
    ).toEqual({ status: "apply", goal: "change" });
  });

  it("no-ops when the goal is already set", () => {
    expect(
      evaluateRunGoalOverride({
        current: "investigate",
        requested: "investigate",
        overrideCount: 0
      })
    ).toEqual({ status: "noop", goal: "investigate" });
  });

  it("rejects a second override in the same submit", () => {
    const verdict = evaluateRunGoalOverride({
      current: "investigate",
      requested: "change",
      overrideCount: 1
    });
    expect(verdict.status).toBe("reject");
    if (verdict.status === "reject") expect(verdict.code).toBe("override_exhausted");
  });
});
