import { describe, expect, it } from "vitest";

import { fitFontSize } from "./text-fit.js";

describe("fitFontSize", () => {
  const fitsBelow = (limit: number) => (size: number) => size <= limit;

  it("keeps the starting size when the text fits", () => {
    expect(fitFontSize(18, fitsBelow(40))).toBe(18);
  });

  it("finds the largest size that fits, never above the start", () => {
    expect(fitFontSize(18, fitsBelow(13))).toBe(13);
    expect(fitFontSize(28, fitsBelow(27))).toBe(27);
  });

  it("stops at the floor when nothing fits", () => {
    expect(fitFontSize(18, () => false)).toBe(10);
  });

  it("measures few sizes (binary search)", () => {
    let calls = 0;
    fitFontSize(64, (size) => {
      calls += 1;
      return size <= 11;
    });
    expect(calls).toBeLessThanOrEqual(8);
  });
});
