import { describe, expect, it } from "vitest";
import { edgeFadeMask, hiddenEdges } from "./edge-fade.js";
import { STRIP_LINE_STEP, stripWheelOffset } from "./HorizontalStrip.js";

const strip = { offset: 100, content: 900, visible: 600 };

describe("HorizontalStrip (Swift ScrollEdgeExtent twin)", () => {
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
    expect(stripWheelOffset({ offset: 0, content: 500, visible: 600 }, 0, 1, 1)).toBeNull();
  });

  it("fades only the edges that hide content", () => {
    expect(hiddenEdges(strip)).toEqual({ leading: true, trailing: true });
    expect(hiddenEdges({ ...strip, offset: 0 })).toEqual({ leading: false, trailing: true });
    expect(edgeFadeMask({ leading: false, trailing: false }, "x")).toBeUndefined();
    expect(edgeFadeMask({ leading: false, trailing: true }, "x", 32)).toBe(
      "linear-gradient(to right, black 0px, black 0px, black calc(100% - 32px), transparent 100%)"
    );
    expect(edgeFadeMask({ leading: true, trailing: false }, "y", 32)).toBe(
      "linear-gradient(to bottom, transparent 0px, black 32px, black calc(100% - 0px), black 100%)"
    );
  });
});
