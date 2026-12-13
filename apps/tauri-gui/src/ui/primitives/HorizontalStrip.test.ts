import { describe, expect, it } from "vitest";
import { STRIP_LINE_STEP, stripFadeMask, stripFades, stripWheelOffset } from "./HorizontalStrip.js";

const strip = { offset: 100, contentWidth: 900, visibleWidth: 600 };

describe("HorizontalStrip (Swift HorizontalStripExtent twin)", () => {
  it("scrolls a wheel down toward the trailing edge", () => {
    expect(stripWheelOffset(strip, 0, 1, 1)).toBe(100 + STRIP_LINE_STEP);
    expect(stripWheelOffset(strip, 0, -20, 0)).toBe(80);
  });

  it("clamps to the scrollable range", () => {
    expect(stripWheelOffset(strip, 0, 50, 1)).toBe(300);
    expect(stripWheelOffset(strip, 0, -50, 1)).toBe(0);
  });

  it("leaves edges and horizontal gestures to the page", () => {
    expect(stripWheelOffset({ ...strip, offset: 300 }, 0, 1, 1)).toBeNull();
    expect(stripWheelOffset(strip, 8, 2, 0)).toBeNull();
    expect(
      stripWheelOffset({ offset: 0, contentWidth: 500, visibleWidth: 600 }, 0, 1, 1)
    ).toBeNull();
  });

  it("fades only the edges that hide content", () => {
    expect(stripFades(strip)).toEqual({ leading: true, trailing: true });
    expect(stripFades({ ...strip, offset: 0 })).toEqual({ leading: false, trailing: true });
    expect(stripFadeMask({ leading: false, trailing: false })).toBeUndefined();
    expect(stripFadeMask({ leading: false, trailing: true }, 32)).toBe(
      "linear-gradient(to right, black 0px, black 0px, black calc(100% - 32px), transparent 100%)"
    );
  });
});
