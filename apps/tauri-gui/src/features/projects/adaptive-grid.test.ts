import { describe, expect, it } from "vitest";
import { adaptiveGridColumns } from "./adaptive-grid.js";

describe("adaptiveGridColumns (SwiftUI .adaptive)", () => {
  it("packs Swift's 2 × 320 columns in the 738 px pane beside the detail panel", () => {
    expect(adaptiveGridColumns(738, 240, 320, 14)).toEqual({
      count: 2,
      columnWidth: 320,
      totalWidth: 654
    });
  });

  it("shrinks columns toward the minimum before dropping one", () => {
    const grid = adaptiveGridColumns(900, 240, 320, 14);
    expect(grid.count).toBe(3);
    expect(grid.columnWidth).toBeCloseTo(290.67, 1);
  });

  it("keeps one column in narrow panes", () => {
    expect(adaptiveGridColumns(200, 240, 320, 14).count).toBe(1);
  });
});
