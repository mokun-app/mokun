import { describe, expect, it } from "vitest";
import { designWorkingLine } from "./design-progress.js";

const step = (id: string, phase: string, title: string, activity?: string) => ({
  id,
  kind: "tool",
  phase,
  title,
  summary: "",
  icon: "tool",
  ...(activity ? { activity } : {})
});

describe("designWorkingLine", () => {
  it("reads the running step's live activity, else its title", () => {
    expect(
      designWorkingLine({
        steps: [
          step("a", "completed", "Read DESIGN.md"),
          step("b", "running", "Write deck.html", "Writing slide 3 of 8")
        ]
      })
    ).toBe("Writing slide 3 of 8");
    expect(designWorkingLine({ steps: [step("a", "running", "Write deck.html")] })).toBe(
      "Write deck.html"
    );
  });

  it("falls back to the last step and is empty without a turn", () => {
    expect(designWorkingLine({ steps: [step("a", "completed", "Read DESIGN.md")] })).toBe(
      "Read DESIGN.md"
    );
    expect(designWorkingLine(null)).toBeNull();
    expect(designWorkingLine({ steps: [{ nonsense: true }] })).toBeNull();
  });
});
