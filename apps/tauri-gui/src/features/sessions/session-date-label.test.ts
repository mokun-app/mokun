import { describe, expect, it } from "vitest";
import { groupedRowDate, sessionDateLabel } from "./session-date-label.js";

const NOW = new Date(2026, 8, 11, 15, 30); // Sep 11 2026, local

describe("sessionDateLabel", () => {
  it("labels same-day timestamps as Today", () => {
    expect(sessionDateLabel(new Date(2026, 8, 11, 8, 0).getTime(), NOW)).toBe("Today");
    expect(sessionDateLabel(new Date(2026, 8, 11, 23, 59).getTime(), NOW)).toBe("Today");
  });

  it("labels the previous local day as Yesterday", () => {
    expect(sessionDateLabel(new Date(2026, 8, 10, 9, 0).getTime(), NOW)).toBe("Yesterday");
    // 25 hours ago but still only one calendar day back.
    expect(sessionDateLabel(new Date(2026, 8, 10, 14, 0).getTime(), NOW)).toBe("Yesterday");
  });

  it("falls back to the numeric short date beyond yesterday", () => {
    const label = sessionDateLabel(new Date(2026, 8, 9).getTime(), NOW);
    // Locale-dependent separators, always numeric 2-digit fields (Swift `.short`).
    expect(label).toMatch(/^\d{2}\D\d{2}\D\d{2}$/);
  });

  it("uses a different year in the label for older timestamps", () => {
    const label = sessionDateLabel(new Date(2024, 0, 5).getTime(), NOW);
    expect(label).toMatch(/24/);
  });

  it("renders a dash for invalid or missing timestamps", () => {
    expect(sessionDateLabel(0, NOW)).toBe("—");
    expect(sessionDateLabel(Number.NaN, NOW)).toBe("—");
  });
});

describe("groupedRowDate", () => {
  it("shows the time of day under the Today and Yesterday headings", () => {
    const at = new Date(2026, 8, 11, 9, 5).getTime();
    expect(groupedRowDate(at, "today", NOW)).toMatch(/9:05|09:05/);
    expect(groupedRowDate(new Date(2026, 8, 10, 14, 0).getTime(), "yesterday", NOW)).toMatch(
      /2:00|14:00/
    );
  });

  it("keeps the date label under other headings", () => {
    expect(groupedRowDate(new Date(2026, 8, 11, 9, 5).getTime(), "pinned", NOW)).toBe("Today");
    expect(groupedRowDate(new Date(2026, 8, 9).getTime(), "previous7", NOW)).toMatch(
      /^\d{2}\D\d{2}\D\d{2}$/
    );
  });
});
