import { describe, expect, it } from "vitest";
import type { ChatStepView, TurnPresentationView } from "../../domain/presentation.js";
import { overlayHydratedSteps } from "./use-turn-hydration.js";

function step(id: string, overrides: Partial<ChatStepView> = {}): ChatStepView {
  return {
    id,
    kind: "thinking",
    phase: "completed",
    title: id,
    summary: id,
    icon: "memory",
    ...overrides
  };
}

function turn(steps: ChatStepView[]): TurnPresentationView {
  return { turnId: "turn-1", steps, startedAt: 1, bodiesDeferred: true };
}

describe("overlayHydratedSteps", () => {
  it("keeps full bodies of unchanged steps while the rail grows", () => {
    const snapshot = turn([step("th1", { reasoning: "the whole first thought" })]);
    const onScreen = turn([
      step("th1", { reasoning: "the whole" }),
      step("t1", { kind: "tool", icon: "tool", phase: "running" })
    ]);

    const merged = overlayHydratedSteps(onScreen, snapshot);

    expect(merged.steps.map((s) => s.id)).toEqual(["th1", "t1"]);
    expect(merged.steps[0]?.reasoning).toBe("the whole first thought");
    expect(merged.steps[1]?.phase).toBe("running");
  });

  it("takes the rail's own step once its phase moved past the snapshot", () => {
    const snapshot = turn([step("th1", { phase: "running", reasoning: "half" })]);
    const onScreen = turn([step("th1", { reasoning: "settled head" })]);

    expect(overlayHydratedSteps(onScreen, snapshot).steps[0]?.reasoning).toBe("settled head");
  });
});
