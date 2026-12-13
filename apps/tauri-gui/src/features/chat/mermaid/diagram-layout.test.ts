import { describe, expect, it } from "vitest";
import {
  DIAGRAM_FONT_PX,
  INLINE_SCALE_FLOOR,
  MIN_LABEL_PX,
  clampZoom,
  edgeFades,
  inlineHeight,
  inlineHeightCap,
  inlineScale,
  viewerFitScale,
  wheelZoomFactor,
  zoomAnchoredScroll
} from "./diagram-layout.js";

describe("inline floor", () => {
  it("is derived so labels never drop below the minimum legible size", () => {
    expect(INLINE_SCALE_FLOOR).toBeCloseTo(12 / 14, 6);
    expect(DIAGRAM_FONT_PX * INLINE_SCALE_FLOOR).toBeGreaterThanOrEqual(MIN_LABEL_PX);
  });
});

describe("inlineScale", () => {
  it("fits a narrow diagram without upscaling it", () => {
    expect(inlineScale(400, 730)).toEqual({ scale: 1, pans: false });
  });

  it("shrinks a diagram to the available width above the floor", () => {
    const result = inlineScale(800, 730);
    expect(result.pans).toBe(false);
    expect(result.scale).toBeCloseTo(730 / 800, 6);
  });

  it("holds the floor for a 5-actor sequence diagram at 730 px and pans", () => {
    expect(inlineScale(1050, 730)).toEqual({ scale: INLINE_SCALE_FLOOR, pans: true });
  });

  it("holds the floor for a long LR chain and pans", () => {
    const result = inlineScale(1846, 730);
    expect(result).toEqual({ scale: INLINE_SCALE_FLOOR, pans: true });
    expect(DIAGRAM_FONT_PX * result.scale).toBeGreaterThanOrEqual(MIN_LABEL_PX);
  });

  it("shows natural size before the width is measured", () => {
    expect(inlineScale(1946, null)).toEqual({ scale: 1, pans: false });
    expect(inlineScale(1946, 0)).toEqual({ scale: 1, pans: false });
  });
});

describe("inline height", () => {
  it("caps at 70 percent of the chat viewport", () => {
    expect(inlineHeightCap(900)).toBe(630);
    expect(inlineHeightCap(null)).toBeNull();
  });

  it("clips a tall diagram until expanded", () => {
    expect(inlineHeight(1400, 630, false)).toEqual({ height: 630, clippable: true, clipped: true });
    expect(inlineHeight(1400, 630, true)).toEqual({
      height: 1400,
      clippable: true,
      clipped: false
    });
  });

  it("leaves a short diagram at its own height", () => {
    expect(inlineHeight(300, 630, false)).toEqual({
      height: 300,
      clippable: false,
      clipped: false
    });
    expect(inlineHeight(3000, null, false)).toEqual({
      height: 3000,
      clippable: false,
      clipped: false
    });
  });
});

describe("viewer zoom", () => {
  it("opens fitted, capped at 2x", () => {
    expect(viewerFitScale({ width: 1946, height: 160 }, { width: 1200, height: 800 })).toBeCloseTo(
      1200 / 1946,
      6
    );
    expect(viewerFitScale({ width: 200, height: 100 }, { width: 1200, height: 800 })).toBe(2);
    expect(viewerFitScale({ width: 600, height: 1800 }, { width: 1200, height: 800 })).toBeCloseTo(
      800 / 1800,
      6
    );
  });

  it("clamps the zoom to 0.2x to 6x", () => {
    expect(clampZoom(0.05)).toBe(0.2);
    expect(clampZoom(9)).toBe(6);
    expect(clampZoom(1.5)).toBe(1.5);
  });

  it("zooms by about a fifth per mouse notch and smoothly for a pinch", () => {
    expect(wheelZoomFactor(-100, 0)).toBeCloseTo(Math.exp(0.25), 6);
    expect(wheelZoomFactor(100, 0)).toBeCloseTo(Math.exp(-0.25), 6);
    expect(wheelZoomFactor(-2, 0)).toBeCloseTo(Math.exp(0.02), 6);
    expect(wheelZoomFactor(-3, 1)).toBeCloseTo(Math.exp(0.25), 6);
  });

  it("keeps the point under the cursor fixed while zooming a large diagram", () => {
    const base = {
      viewport: { width: 1000, height: 700 },
      natural: { width: 2000, height: 1200 },
      inset: 24
    };
    const next = zoomAnchoredScroll({
      ...base,
      scroll: { x: 300, y: 100 },
      cursor: { x: 400, y: 250 },
      from: 1,
      to: 2
    });
    // Content point under the cursor: (300 + 400 - 24, 100 + 250 - 24) at scale 1.
    expect(next.x).toBeCloseTo(676 * 2 + 24 - 400, 6);
    expect(next.y).toBeCloseTo(326 * 2 + 24 - 250, 6);
  });

  it("re-centres when the diagram becomes smaller than the viewport", () => {
    const next = zoomAnchoredScroll({
      viewport: { width: 1000, height: 700 },
      natural: { width: 400, height: 200 },
      inset: 24,
      scroll: { x: 0, y: 0 },
      cursor: { x: 500, y: 350 },
      from: 1,
      to: 0.5
    });
    // Centred content at the centre cursor needs no scroll offset.
    expect(next.x).toBeCloseTo(0, 6);
    expect(next.y).toBeCloseTo(0, 6);
  });
});

describe("edgeFades", () => {
  it("fades only the hidden side of a block scrolled to the start", () => {
    expect(edgeFades(0, 730, 1459)).toEqual({ start: false, end: true });
  });

  it("fades both sides mid-scroll and neither when everything is visible", () => {
    expect(edgeFades(200, 730, 1459)).toEqual({ start: true, end: true });
    expect(edgeFades(729, 730, 1459)).toEqual({ start: true, end: false });
    expect(edgeFades(0, 730, 730)).toEqual({ start: false, end: false });
  });
});
