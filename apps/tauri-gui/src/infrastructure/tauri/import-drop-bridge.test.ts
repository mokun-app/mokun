import { describe, expect, it } from "vitest";
import { dropInZone } from "./import-drop-bridge.js";

const zone = () => ({ left: 100, right: 300, top: 200, bottom: 290 });

describe("dropInZone", () => {
  it("converts physical pixels to CSS pixels before the hit test", () => {
    expect(dropInZone({ phase: "hover", x: 400, y: 500 }, zone, 2)).toBe(true);
    expect(dropInZone({ phase: "hover", x: 400, y: 700 }, zone, 2)).toBe(false);
  });

  it("misses while the zone is off screen", () => {
    expect(dropInZone({ phase: "hover", x: 400, y: 500 }, () => null, 2)).toBe(false);
  });
});
