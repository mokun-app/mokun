import { describe, expect, it } from "vitest";
import { shouldEnableImplementationPlanSteps, seedImplementationSteps } from "./bootstrap-steps.js";
import type { WorkplanEpoch } from "./types.js";

function emptyEpoch(): WorkplanEpoch {
  const now = new Date().toISOString();
  return {
    id: "epoch-1",
    goal: "",
    steps: [],
    openedAt: now,
    updatedAt: now,
    status: "active",
    layout: [],
    conventions: []
  };
}

describe("shouldEnableImplementationPlanSteps", () => {
  it("does not seed scaffold/verify steps on an existing tree", () => {
    expect(
      shouldEnableImplementationPlanSteps({
        pendingTodoCount: 0,
        hasPlanSteps: false,
        occupancy: "existing",
        greenfield: false
      })
    ).toBe(false);
  });

  it("does not auto-seed on empty occupancy", () => {
    expect(
      shouldEnableImplementationPlanSteps({
        pendingTodoCount: 0,
        hasPlanSteps: false,
        occupancy: "empty",
        greenfield: true
      })
    ).toBe(false);
  });

  it("does not seed on sparse occupancy from wording alone", () => {
    expect(
      shouldEnableImplementationPlanSteps({
        pendingTodoCount: 0,
        hasPlanSteps: false,
        occupancy: "sparse",
        greenfield: true
      })
    ).toBe(false);
  });

  it("does not seed from pendingTodoCount alone on empty occupancy", () => {
    expect(
      shouldEnableImplementationPlanSteps({
        pendingTodoCount: 6,
        hasPlanSteps: false,
        occupancy: "empty",
        greenfield: true
      })
    ).toBe(false);
  });

  it("keeps already-authored plan steps", () => {
    expect(
      shouldEnableImplementationPlanSteps({
        pendingTodoCount: 0,
        hasPlanSteps: true,
        occupancy: "existing",
        greenfield: false
      })
    ).toBe(true);
  });
});

describe("seedImplementationSteps", () => {
  it("uses generic steps only (no stack-specific templates)", () => {
    const epoch = seedImplementationSteps(emptyEpoch(), {
      userMessage: "Build a Next.js app with App Router",
      servingClass: "hosted"
    });
    expect(epoch.steps.some((s) => s.id === "database")).toBe(false);
    expect(epoch.steps.some((s) => s.id === "implement")).toBe(true);
    expect(epoch.steps.some((s) => s.id === "scaffold")).toBe(true);
    expect(epoch.steps.some((s) => s.id === "verify")).toBe(true);
  });
});
