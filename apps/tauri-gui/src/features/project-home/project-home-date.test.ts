import { describe, expect, it } from "vitest";
import { homeRowDate } from "./project-home-date.js";

const now = new Date(2026, 11, 12, 15, 30);

describe("homeRowDate", () => {
  it("shows the time today", () => {
    expect(homeRowDate(new Date(2026, 11, 12, 9, 5).getTime(), now)).toMatch(/9.05/);
  });

  it("shows a weekday name within the last week, yesterday included", () => {
    const yesterday = homeRowDate(new Date(2026, 11, 11, 23, 59).getTime(), now);
    expect(yesterday).not.toMatch(/\d/);
    expect(homeRowDate(new Date(2026, 11, 6, 8, 0).getTime(), now)).not.toMatch(/\d/);
  });

  it("shows month and day from a week on", () => {
    expect(homeRowDate(new Date(2026, 10, 25, 8, 0).getTime(), now)).toMatch(/25/);
  });

  it("is empty without a date", () => {
    expect(homeRowDate(0, now)).toBe("");
  });
});
