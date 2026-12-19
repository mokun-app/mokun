import { describe, expect, it } from "vitest";
import { thoughtMode, toggledThought } from "./beat-thought.js";

describe("thoughtMode", () => {
  it("streams in a window and rests as a two-line tail at the standard density", () => {
    expect(thoughtMode({ density: "standard", windowed: true, open: null })).toBe("window");
    expect(thoughtMode({ density: "standard", windowed: false, open: null })).toBe("tail");
  });

  it("hides every thought at the compact density until the reader opens it", () => {
    expect(thoughtMode({ density: "compact", windowed: true, open: null })).toBe("hidden");
    expect(thoughtMode({ density: "compact", windowed: false, open: true })).toBe("full");
    expect(thoughtMode({ density: "compact", windowed: false, open: false })).toBe("hidden");
  });

  it("shows finished thoughts in full at the detailed density, a streaming one in its window", () => {
    expect(thoughtMode({ density: "detailed", windowed: false, open: null })).toBe("full");
    expect(thoughtMode({ density: "detailed", windowed: true, open: null })).toBe("window");
    expect(thoughtMode({ density: "detailed", windowed: false, open: false })).toBe("tail");
  });

  it("lets the click win over the density", () => {
    expect(thoughtMode({ density: "standard", windowed: true, open: true })).toBe("full");
    expect(toggledThought("full")).toBe(false);
    expect(toggledThought("tail")).toBe(true);
    expect(toggledThought("hidden")).toBe(true);
  });
});
