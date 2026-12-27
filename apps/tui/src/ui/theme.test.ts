import { describe, expect, it } from "vitest";

import { followBackground, paint } from "./theme.js";

describe("followBackground", () => {
  it("repaints with the light palette on a light ground", () => {
    followBackground({ r: 20, g: 20, b: 20 });
    const dark = paint.userBand("hello");
    followBackground({ r: 250, g: 244, b: 236 });
    expect(paint.userBand("hello")).not.toBe(dark);
    followBackground({ r: 20, g: 20, b: 20 });
    expect(paint.userBand("hello")).toBe(dark);
  });
});
