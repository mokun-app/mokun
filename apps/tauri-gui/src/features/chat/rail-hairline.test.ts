import { describe, expect, it } from "vitest";
import { hairlineSegments, pixelAligned, RAIL_MARK_GAP } from "./rail-hairline.js";

describe("the hairline of an open group", () => {
  it("breaks around every mark and drops stubs too short to read as line", () => {
    // Above the first dot only 12 - 3 - gap = 4 px are left: too short to draw.
    expect(
      hairlineSegments(
        [
          { center: 60, radius: 3 },
          { center: 12, radius: 3 }
        ],
        120
      )
    ).toEqual([
      { top: 12 + 3 + RAIL_MARK_GAP, bottom: 60 - 3 - RAIL_MARK_GAP },
      { top: 60 + 3 + RAIL_MARK_GAP, bottom: 120, runsOut: true }
    ]);
  });

  it("runs the whole height without marks and stops short of a last mark near the bottom", () => {
    expect(hairlineSegments([], 40)).toEqual([{ top: 0, bottom: 40, runsOut: true }]);
    expect(hairlineSegments([{ center: 20, radius: 3 }], 30)).toEqual([
      { top: 0, bottom: 20 - 3 - RAIL_MARK_GAP }
    ]);
  });

  it("puts a dot on the nearest device pixel", () => {
    expect(pixelAligned(6.7, 1)).toBe(7);
    expect(pixelAligned(6.7, 2)).toBe(6.5);
    expect(pixelAligned(6.7, 0)).toBe(6.7);
  });
});
