import { describe, expect, it } from "vitest";
import { foldThought, thoughtMode, thoughtTail, toggledThought } from "./beat-thought.js";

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

describe("a finished thought's tail", () => {
  /** A stand-in for the probe: a candidate fits when it is at most `limit` characters. */
  const fitsIn = (limit: number) => (candidate: string) => candidate.length <= limit;

  it("folds paragraphs and markdown marks into one paragraph of words", () => {
    expect(
      foldThought(
        "Now three short tips:\n\n1. Keep the leaves dry.\n\n## Next\n**Water** at the roots."
      )
    ).toBe("Now three short tips: 1. Keep the leaves dry. Next Water at the roots.");
  });

  it("is the whole thought when it fits", () => {
    expect(thoughtTail("Read the seed list.", fitsIn(80))).toBe("Read the seed list.");
    expect(thoughtTail("", fitsIn(0))).toBe("");
  });

  it("starts at the earliest sentence whose rest still fits", () => {
    const folded =
      "Step one reads the beds. Step two counts the packets. Step three writes the sheet.";
    expect(thoughtTail(folded, fitsIn(60))).toBe(
      "Step two counts the packets. Step three writes the sheet."
    );
    expect(thoughtTail(folded, fitsIn(30))).toBe("Step three writes the sheet.");
  });

  it("keeps the most words from the end behind an ellipsis when the last sentence is too long", () => {
    const folded = "Short one. The planner counts every packet in every bed against the catalog";
    const tail = thoughtTail(folded, fitsIn(30));
    expect(tail).toBe("\u2026every bed against the catalog");
    // One word more would not fit.
    expect(`\u2026in ${tail.slice(1)}`.length).toBeGreaterThan(30);
  });

  it("falls back to the last word when nothing longer fits", () => {
    expect(thoughtTail("alpha beta gamma", fitsIn(3))).toBe("\u2026gamma");
  });
});
