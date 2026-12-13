import { describe, expect, it } from "vitest";
import type { ChatStepView } from "../../domain/presentation.js";
import { runningStepSince, settledStepSeconds } from "./step-time.js";

function tool(fields: Partial<ChatStepView>): ChatStepView {
  return {
    id: "s1",
    kind: "tool",
    phase: "completed",
    title: "Ran a command",
    ...fields
  } as ChatStepView;
}

describe("settledStepSeconds", () => {
  it("is the wall time of a settled step", () => {
    const step = tool({ startedAt: 1_700_000_000_000, completedAt: 1_700_000_042_400 });
    expect(settledStepSeconds([step])).toBe(42);
  });

  it("sums the members of a merged row", () => {
    const members = [
      tool({ startedAt: 1_000, completedAt: 2_600 }),
      tool({ phase: "failed", startedAt: 9_000, completedAt: 11_000 })
    ];
    expect(settledStepSeconds(members)).toBe(4);
  });

  it("shows no time for a quick step, a running one or one without stamps", () => {
    expect(settledStepSeconds([tool({ startedAt: 1_000, completedAt: 1_300 })])).toBeNull();
    expect(settledStepSeconds([tool({ startedAt: 1_000, completedAt: 1_600 })])).toBe(1);
    expect(settledStepSeconds([tool({ phase: "running", startedAt: 1_000 })])).toBeNull();
    expect(settledStepSeconds([tool({ startedAt: 1_000 })])).toBeNull();
    expect(settledStepSeconds([])).toBeNull();
  });
});

describe("runningStepSince", () => {
  it("is the start of the step in flight", () => {
    const steps = [
      tool({ startedAt: 1_000, completedAt: 2_000 }),
      tool({ phase: "running", startedAt: 5_000 })
    ];
    expect(runningStepSince(steps)).toBe(5_000);
    expect(runningStepSince([steps[0]!])).toBeNull();
  });
});
