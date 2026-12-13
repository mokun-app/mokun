import { describe, expect, it } from "vitest";
import { foldSwatches, swatchesPerRow } from "./design-swatch-fold.js";

describe("swatchesPerRow", () => {
  it("fits as many cells as the width holds, at least one", () => {
    expect(swatchesPerRow(256, 24, 8)).toBe(8);
    expect(swatchesPerRow(247, 24, 8)).toBe(7);
    expect(swatchesPerRow(0, 24, 8)).toBe(1);
  });
});

describe("foldSwatches", () => {
  it("draws everything that fits in two rows", () => {
    expect(foldSwatches(16, 8, false)).toEqual({ visible: 16, folds: false, hidden: 0 });
  });

  it("trades the last cell of the second row for a +N cell", () => {
    expect(foldSwatches(20, 8, false)).toEqual({ visible: 15, folds: true, hidden: 5 });
  });

  it("shows all swatches and keeps a fold cell once expanded", () => {
    expect(foldSwatches(20, 8, true)).toEqual({ visible: 20, folds: true, hidden: 0 });
  });

  it("folds a narrow single-column grid too", () => {
    expect(foldSwatches(5, 1, false)).toEqual({ visible: 1, folds: true, hidden: 4 });
  });
});
