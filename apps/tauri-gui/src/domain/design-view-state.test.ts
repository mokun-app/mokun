import { describe, expect, it } from "vitest";
import { designViewState, type DesignViewSource } from "./design-view-state.js";

const plain: DesignViewSource = { version: null, deck: null, motion: null, device: "fit" };

describe("designViewState", () => {
  it("says nothing for the plain current page", () => {
    expect(designViewState(plain)).toBeUndefined();
  });

  it("names an earlier version by its run id", () => {
    expect(designViewState({ ...plain, version: "run-17" })).toEqual({ version: "run-17" });
  });

  it("carries a deck's zero-based slide and total", () => {
    expect(designViewState({ ...plain, deck: { index: 3, total: 9 } })).toEqual({
      slide: { index: 3, total: 9 }
    });
  });

  it("carries a film's time and the scene that time falls in", () => {
    const motion = {
      duration: 12,
      scenes: [
        { id: "hook", at: 0 },
        { id: "reveal", at: 3.2 }
      ],
      time: 4,
      playing: false
    };
    expect(designViewState({ ...plain, motion })).toEqual({ motion: { time: 4, scene: "reveal" } });
    expect(
      designViewState({ ...plain, motion: { ...motion, scenes: [{ id: "x", at: 9 }] } })
    ).toEqual({ motion: { time: 4 } });
  });

  it("names a device preset with its layout size, and nothing for Fit", () => {
    expect(designViewState({ ...plain, device: "phone" })).toEqual({
      device: { name: "phone", width: 390, height: 844 }
    });
    expect(designViewState({ ...plain, device: "fit" })).toBeUndefined();
  });
});
