import { describe, expect, it } from "vitest";
import { relativeOpened } from "./WelcomeRecentSpaceRow.js";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describe("relativeOpened (Swift .relative(presentation: .named))", () => {
  it("names the largest whole unit", () => {
    expect(relativeOpened(0, 8 * DAY + 19 * HOUR, "en")).toBe("last wk.");
    expect(relativeOpened(0, 3 * DAY, "en")).toBe("3 days ago");
    expect(relativeOpened(0, DAY + 2 * HOUR, "en")).toBe("yesterday");
    expect(relativeOpened(0, 4 * MIN + 12_000, "en")).toBe("4 min. ago");
    expect(relativeOpened(0, 2 * HOUR, "en")).toBe("2 hr. ago");
  });

  it("says now for the last minute and never goes into the future", () => {
    expect(relativeOpened(0, 30_000, "en")).toBe("now");
    expect(relativeOpened(10, 0, "en")).toBe("now");
  });
});
