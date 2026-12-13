import { describe, expect, it } from "vitest";
import { tileClip } from "./BoardZoomLayer.js";

describe("tileClip", () => {
  it("clips the layer down to the tile, in the layer's own coordinates", () => {
    const layer = { left: 100, top: 50, width: 800, height: 600 };
    const tile = { x: 200, y: 150, width: 300, height: 200 };
    expect(tileClip(tile, layer)).toBe("inset(100px 400px 300px 100px round 8px)");
  });

  it("never opens wider than the layer when the tile reaches past it", () => {
    const layer = { left: 0, top: 0, width: 400, height: 300 };
    expect(tileClip({ x: -20, y: -10, width: 500, height: 400 }, layer)).toBe(
      "inset(0px 0px 0px 0px round 8px)"
    );
  });
});
