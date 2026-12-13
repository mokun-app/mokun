import { describe, expect, it } from "vitest";

import {
  alignParts,
  dropTarget,
  handleParts,
  partAt,
  resizeSize,
  spacingValue,
  type Sibling
} from "./direct-edit-geometry.js";

const column: Sibling[] = [0, 1, 2].map((index) => ({
  index,
  box: { left: 0, top: index * 50, width: 200, height: 40 }
}));
const row: Sibling[] = [0, 1, 2].map((index) => ({
  index,
  box: { left: index * 110, top: 0, width: 100, height: 40 }
}));

describe("direct manipulation geometry", () => {
  it("drops next to the sibling under the pointer, before its first half and after its second", () => {
    expect(dropTarget(column, 2, 100, 5)).toEqual({ index: 0, position: "before" });
    expect(dropTarget(column, 2, 100, 35)).toEqual({ index: 0, position: "after" });
    expect(dropTarget(row, 0, 250, 20)).toEqual({ index: 2, position: "before" });
    expect(dropTarget(row, 0, 290, 20)).toEqual({ index: 2, position: "after" });
  });

  it("reports no drop where the order stays, and snaps to the nearest sibling outside all", () => {
    expect(dropTarget(column, 1, 100, 60)).toBeNull();
    expect(dropTarget(column, 1, 100, 5)).toEqual({ index: 0, position: "before" });
    expect(dropTarget(column, 0, 100, 400)).toEqual({ index: 2, position: "after" });
    expect(dropTarget(column.slice(0, 1), 0, 10, 10)).toBeNull();
  });

  it("grows a margin outward and a padding inward, and keeps padding at zero or more", () => {
    expect(spacingValue("margin", "top", 20, 0, -12)).toBe(32);
    expect(spacingValue("margin", "left", 20, -5, 99)).toBe(25);
    expect(spacingValue("margin", "bottom", 4, 0, -30)).toBe(-26);
    expect(spacingValue("padding", "right", 10, -6, 0)).toBe(16);
    expect(spacingValue("padding", "top", 10, 0, 40)).toBe(50);
    expect(spacingValue("padding", "bottom", 10, 0, 40)).toBe(0);
  });

  it("resizes only the sides a handle moves and keeps a minimum", () => {
    const start = { width: 100, height: 60 };
    expect(resizeSize("e", start, 30, 99)).toEqual({ width: 130, height: null });
    expect(resizeSize("s", start, 99, -20)).toEqual({ width: null, height: 40 });
    expect(resizeSize("se", start, -500, -500)).toEqual({ width: 8, height: 8 });
  });

  it("hits resize handles before spacing handles, and padding handles only on a roomy box", () => {
    const roomy = handleParts({ left: 100, top: 100, width: 200, height: 100 }, { resize: true });
    expect(partAt(roomy, 300, 200)?.id).toBe("resize:se");
    expect(partAt(roomy, 300, 150)?.id).toBe("resize:e");
    expect(roomy.map((part) => part.id)).toContain("padding:left");
    const tiny = handleParts({ left: 100, top: 100, width: 30, height: 20 }, { resize: false });
    expect(tiny.map((part) => part.id)).toEqual([
      "margin:top",
      "margin:right",
      "margin:bottom",
      "margin:left"
    ]);
    expect(partAt(roomy, 5, 5)).toBeNull();
  });

  it("places the align row above the selection, below it at the top edge, inside the viewport", () => {
    const viewport = { width: 800, height: 600 };
    const above = alignParts({ left: 300, top: 200, width: 100, height: 50 }, viewport);
    expect(above).toHaveLength(8);
    expect(above[0]!.y).toBeLessThan(200);
    const below = alignParts({ left: 300, top: 5, width: 100, height: 50 }, viewport);
    expect(below[0]!.y).toBeGreaterThan(55);
    const edge = alignParts({ left: 780, top: 200, width: 40, height: 50 }, viewport);
    expect(Math.max(...edge.map((part) => part.x + part.w))).toBeLessThanOrEqual(800);
  });
});
