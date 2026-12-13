import { describe, expect, it } from "vitest";
import { pngPixelSize } from "./diagram-export.js";

describe("pngPixelSize", () => {
  it("exports at 2x", () => {
    expect(pngPixelSize(1946, 160)).toEqual({ width: 3892, height: 320 });
    expect(pngPixelSize(107.796875, 333.234375)).toEqual({ width: 216, height: 666 });
  });

  it("stays inside the canvas limit for an extreme diagram", () => {
    const size = pngPixelSize(12000, 400);
    expect(size.width).toBeLessThanOrEqual(16384);
    expect(size.width / size.height).toBeCloseTo(30, 0);
  });
});
