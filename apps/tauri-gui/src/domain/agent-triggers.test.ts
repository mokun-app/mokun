import { describe, expect, it } from "vitest";
import {
  nextRunText,
  triggerGlyph,
  triggerKindGlyph,
  triggerLabel,
  triggersSummary
} from "./agent-triggers.js";

describe("trigger summaries", () => {
  it("shows the runtime's wording and only falls back to the raw kind", () => {
    const schedule = { kind: "schedule", every: "day", at: "07:30" } as const;
    expect(triggerLabel(schedule, "Every day at 7:30 AM")).toBe("Every day at 7:30 AM");
    expect(triggerLabel(schedule)).toBe("schedule");
    expect(triggerLabel({ kind: "folder", path: "/in" }, "")).toBe("folder");
  });

  it("joins the wire summaries of a row and words the empty list", () => {
    expect(triggersSummary([])).toBe("Only when you start it with @");
    expect(
      triggersSummary(
        [
          { kind: "folder", path: "/a" },
          { kind: "folder", path: "/b" }
        ],
        ["New files in /a"]
      )
    ).toBe("New files in /a · folder");
  });
});

describe("next run text", () => {
  const now = new Date(2026, 10, 7, 9, 0);
  it("says today, tomorrow, a weekday within a week, else the date", () => {
    expect(nextRunText(new Date(2026, 10, 7, 18, 0).toISOString(), now)).toMatch(/^Today, /);
    expect(nextRunText(new Date(2026, 10, 8, 8, 0).toISOString(), now)).toMatch(/^Tomorrow, /);
    expect(nextRunText(new Date(2026, 10, 10, 8, 0).toISOString(), now)).toMatch(/^Tue, /);
    expect(nextRunText(new Date(2026, 10, 20, 8, 0).toISOString(), now)).toMatch(/^Nov 20, /);
    expect(nextRunText("not a date", now)).toBeNull();
  });
});

describe("opaque triggers", () => {
  it("take the runtime's wording and are drawn with a warning glyph", () => {
    const opaque = { kind: "opaque", raw: { kind: "webhook" } } as const;
    expect(triggerKindGlyph(opaque)).toBe("warning");
    expect(triggerGlyph([opaque])).toBe("warning");
    expect(triggersSummary([opaque], ["On a webhook"])).toBe("On a webhook");
  });
});
