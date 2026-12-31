import { describe, expect, it } from "vitest";
import {
  SNAP_REVEAL_THRESHOLD,
  atomicBlockEnd,
  nextVisibleText,
  smoothRevealStep,
  visibleTarget,
  withUnfinishedLinkAsLabel
} from "./streaming-markdown-reveal.js";

describe("streaming-markdown-reveal", () => {
  it("hides an incomplete trailing mermaid fence", () => {
    expect(visibleTarget("Intro\n\n```mermaid\ngraph TD")).toBe("Intro");
  });

  it("keeps a complete mermaid fence", () => {
    const text = "Intro\n\n```mermaid\ngraph TD\nA-->B\n```\n";
    expect(visibleTarget(text)).toBe(text);
  });

  it("hides an incomplete trailing table", () => {
    expect(visibleTarget("Before\n\n| a | b |\n| - | - |\n| 1 |")).toBe("Before");
  });

  it("shows a link whose address is still arriving as its label", () => {
    expect(withUnfinishedLinkAsLabel("See [`a.ts`](file:///ws/sr")).toBe("See `a.ts`");
    expect(withUnfinishedLinkAsLabel("See ![shot](file:///ws/sr")).toBe("See ");
    for (const text of ["See [a.ts](file:///ws/a.ts)", "a [b", "```ts\nrun[0](x"]) {
      expect(withUnfinishedLinkAsLabel(text)).toBe(text);
    }
  });

  it("hides an incomplete trailing image URL", () => {
    expect(visibleTarget("See\n![shot](file:///tmp/long")).toBe("See");
  });

  it("paces reveal and snaps large backlogs", () => {
    expect(smoothRevealStep(10, 1 / 60)).toBeGreaterThanOrEqual(1);
    expect(nextVisibleText("ab", "abcdef", 1)).toBe("abcdef");
    expect(SNAP_REVEAL_THRESHOLD).toBe(2000);
  });

  it("jumps atomic mermaid fences in one frame", () => {
    const text = "```mermaid\ngraph TD\nA-->B\n```\n";
    expect(atomicBlockEnd(text, 0)).toBe(text.length - 1);
  });
});
