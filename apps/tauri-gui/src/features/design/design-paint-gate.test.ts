import { describe, expect, it } from "vitest";
import { DESIGN_PAINT_BUDGET_MS } from "@mokun/runtime/design-preview-agent";

import { paintDecision } from "./design-paint-gate.js";

const painted = { state: "complete", visible: 2, text: 40 };

describe("paintDecision", () => {
  it("waits for the agent's ready and a report that shows something", () => {
    expect(paintDecision({ ready: false, report: painted, elapsedMs: 100 })).toBe("wait");
    expect(paintDecision({ ready: true, report: null, elapsedMs: 100 })).toBe("wait");
    expect(
      paintDecision({
        ready: true,
        report: { state: "complete", visible: 0, text: 0 },
        elapsedMs: 100
      })
    ).toBe("wait");
    expect(
      paintDecision({
        ready: true,
        report: { state: "loading", visible: 3, text: 9 },
        elapsedMs: 100
      })
    ).toBe("wait");
  });

  it("reveals a page that painted", () => {
    expect(paintDecision({ ready: true, report: painted, elapsedMs: 100 })).toBe("reveal");
    expect(
      paintDecision({
        ready: true,
        report: { state: "interactive", visible: 0, text: 5 },
        elapsedMs: 0
      })
    ).toBe("reveal");
  });

  it("reveals a page that never shows anything once the budget is spent", () => {
    expect(
      paintDecision({ ready: false, report: null, elapsedMs: DESIGN_PAINT_BUDGET_MS - 1 })
    ).toBe("wait");
    expect(paintDecision({ ready: false, report: null, elapsedMs: DESIGN_PAINT_BUDGET_MS })).toBe(
      "reveal"
    );
  });
});
