import { describe, expect, it } from "vitest";
import type { WorkplanEpoch } from "./types.js";
import { epochWithSliceState, sliceStateFromEpoch } from "./slice-view.js";
import type { SlicePlanState } from "../slice-orchestrator.js";

function baseEpoch(overrides: Partial<WorkplanEpoch> = {}): WorkplanEpoch {
  return {
    id: "epoch-1",
    goal: "Build something",
    openedAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    status: "active",
    steps: [
      { id: "acceptance", title: "Acceptance", requirements: [] },
      {
        id: "core",
        title: "Core slice",
        requirements: [],
        allowedPatterns: ["src/**"],
        acceptanceChecks: ["verify"],
        requiredHarnessChecks: ["workspace_verify_project"]
      },
      {
        id: "polish",
        title: "Polish",
        requirements: [],
        allowedPatterns: ["src/ui/**", "public/**"],
        acceptanceChecks: ["smoke"]
      }
    ],
    layout: [],
    conventions: [],
    activeStepId: "core",
    ...overrides
  };
}

describe("slice-view adapters", () => {
  it("returns null when no step carries slice fields", () => {
    const epoch = baseEpoch({
      steps: [{ id: "impl", title: "Implement", requirements: [] }]
    });
    delete epoch.activeStepId;
    expect(sliceStateFromEpoch(epoch)).toBeNull();
  });

  it("round-trips SlicePlanState through the epoch", () => {
    const epoch = baseEpoch();
    const state = sliceStateFromEpoch(epoch)!;
    expect(state).toEqual({
      slices: [
        {
          id: "core",
          title: "Core slice",
          allowedPatterns: ["src/**"],
          acceptanceChecks: ["verify"],
          requiredHarnessChecks: ["workspace_verify_project"]
        },
        {
          id: "polish",
          title: "Polish",
          allowedPatterns: ["src/ui/**", "public/**"],
          acceptanceChecks: ["smoke"]
        }
      ],
      activeIndex: 0
    });

    const nextState: SlicePlanState = {
      slices: [
        {
          id: "core",
          title: "Core slice",
          allowedPatterns: ["src/**", "lib/**"],
          acceptanceChecks: ["verify"],
          requiredHarnessChecks: ["workspace_verify_project"]
        },
        {
          id: "polish",
          title: "Polish v2",
          allowedPatterns: ["src/ui/**"],
          acceptanceChecks: ["smoke", "qa"]
        },
        {
          id: "deploy",
          title: "Deploy",
          allowedPatterns: ["scripts/**"],
          acceptanceChecks: []
        }
      ],
      activeIndex: 1
    };

    const updated = epochWithSliceState(epoch, nextState);
    expect(updated.activeStepId).toBe("polish");
    expect(updated.steps.find((s) => s.id === "acceptance")).toEqual({
      id: "acceptance",
      title: "Acceptance",
      requirements: []
    });
    const roundTripped = sliceStateFromEpoch(updated)!;
    expect(roundTripped).toEqual(nextState);
  });

  it("derives activeIndex from activeStepId", () => {
    const epoch = baseEpoch({ activeStepId: "polish" });
    expect(sliceStateFromEpoch(epoch)?.activeIndex).toBe(1);
  });

  it("keeps runnable-core as the interactive core id (no legacy alias)", () => {
    const epoch = baseEpoch({
      steps: [
        {
          id: "runnable-core",
          title: "Runnable core: canvas app",
          requirements: [],
          allowedPatterns: ["index.html", "css/**", "js/**"],
          acceptanceChecks: []
        },
        {
          id: "modular-core",
          title: "Modular core",
          requirements: [],
          allowedPatterns: ["js/**"],
          acceptanceChecks: []
        }
      ],
      activeStepId: "runnable-core"
    });
    const state = sliceStateFromEpoch(epoch)!;
    expect(state.slices[0]!.id).toBe("runnable-core");
    expect(state.activeIndex).toBe(0);
  });
});
