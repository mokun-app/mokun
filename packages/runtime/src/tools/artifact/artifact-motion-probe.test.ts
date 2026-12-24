import { describe, expect, it } from "vitest";

import { TRANSFORM_PARTS_SOURCE } from "./artifact-motion-probe.js";

type Parts = { translate: boolean; rotate: boolean; scale: boolean; perspective: boolean };
const transformParts = new Function(`${TRANSFORM_PARTS_SOURCE}; return transformParts;`)() as (
  value: string
) => Parts;

const flags = (parts: Parts): string[] =>
  Object.entries(parts)
    .filter(([, on]) => on)
    .map(([part]) => part);

describe("transform components of a computed matrix", () => {
  it("reads nothing from none and from identity matrices", () => {
    expect(flags(transformParts("none"))).toEqual([]);
    expect(flags(transformParts("matrix(1, 0, 0, 1, 0, 0)"))).toEqual([]);
    expect(
      flags(transformParts("matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)"))
    ).toEqual([]);
  });

  it("separates a scale from the centring translation", () => {
    expect(flags(transformParts("matrix(0.9, 0, 0, 0.9, 0, 0)"))).toEqual(["scale"]);
    expect(flags(transformParts("matrix(1.6, 0, 0, 1.6, -120, -40)"))).toEqual([
      "translate",
      "scale"
    ]);
    expect(flags(transformParts("matrix(1, 0, 0, 1, -50, -20)"))).toEqual(["translate"]);
  });

  it("reads rotation, skew and a mirror", () => {
    expect(flags(transformParts("matrix(0.866, 0.5, -0.5, 0.866, 0, 0)"))).toEqual(["rotate"]);
    expect(flags(transformParts("matrix(1, 0, 0.577, 1, 0, 0)"))).toContain("rotate");
    expect(flags(transformParts("matrix(-1, 0, 0, 1, 0, 0)"))).toEqual(["scale"]);
  });

  it("reads a 3D rotation and perspective", () => {
    const rotateX = "matrix3d(1, 0, 0, 0, 0, 0.5, 0.866, 0, 0, -0.866, 0.5, 0, 0, 0, 0, 1)";
    expect(flags(transformParts(rotateX))).toEqual(["rotate"]);
    const perspective = "matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -0.001, 0, 0, 0, 1)";
    expect(flags(transformParts(perspective))).toEqual(["perspective"]);
  });
});
