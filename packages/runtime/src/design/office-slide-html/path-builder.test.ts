import { describe, expect, it } from "vitest";

import { PathBuilder, arcSweep } from "./path-builder.js";

describe("PathBuilder", () => {
  it("draws a quarter circle from the top to the right as one arc", () => {
    const d = new PathBuilder().moveTo(50, 0).arcTo(50, 50, 270, 90).toString();
    expect(d).toBe("M50 0A50 50 0 0 1 100 50");
  });

  it("sweeps backwards with a negative angle", () => {
    const d = new PathBuilder().moveTo(100, 50).arcTo(50, 50, 0, -90).toString();
    expect(d).toBe("M100 50A50 50 0 0 0 50 0");
  });

  it("splits a full turn into two arcs that close on the start", () => {
    const d = new PathBuilder().moveTo(0, 50).arcTo(50, 50, 180, 360).toString();
    expect(d).toBe("M0 50A50 50 0 0 1 100 50A50 50 0 0 1 0 50");
  });

  it("reads an ellipse arc angle as a ray from the center, not the parametric angle", () => {
    // On a 200 x 100 ellipse the ray at 45 degrees meets the curve at (44.72, 44.72).
    const start = { x: 100 + 44.72136, y: 50 + 44.72136 };
    const d = new PathBuilder().moveTo(start.x, start.y).arcTo(100, 50, 45, 90).toString();
    expect(d).toBe("M144.72 94.72A100 50 0 0 1 55.28 94.72");
  });

  it("scales the path space into the shape's pixels, radii included", () => {
    const d = new PathBuilder(2, 1).moveTo(50, 0).arcTo(50, 50, 270, 90).toString();
    expect(d).toBe("M100 0A100 50 0 0 1 200 50");
  });

  it("measures the parametric sweep of a half turn on an ellipse", () => {
    const { sweep } = arcSweep(100, 50, 0, 180);
    expect(sweep).toBeCloseTo(Math.PI, 6);
  });
});
