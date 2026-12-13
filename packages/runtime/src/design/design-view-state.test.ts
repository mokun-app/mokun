import { describe, expect, it } from "vitest";

import { formatDesignViewState, parseDesignViewState } from "./design-view-state.js";

describe("design view state", () => {
  it("words every field it was given on one compact line", () => {
    const view = parseDesignViewState({
      version: "run-17",
      slide: { index: 3, total: 9, title: "Pricing" },
      motion: { time: 3.2049, scene: "hook" },
      device: { name: "iPhone 15", width: 393, height: 852 }
    });
    expect(formatDesignViewState(view)).toBe(
      "slide 4 of 9 “Pricing” — film at 3.2 s, scene hook — iPhone 15 (393×852) — version of run run-17"
    );
  });

  it("says nothing for what is missing or malformed", () => {
    expect(parseDesignViewState(undefined)).toBeNull();
    expect(parseDesignViewState("slide 4")).toBeNull();
    expect(
      parseDesignViewState({ slide: { index: -1 }, motion: { time: -2 }, device: {} })
    ).toBeNull();
    expect(formatDesignViewState(null)).toBe("");
    expect(formatDesignViewState(parseDesignViewState({ slide: { index: 0 } }))).toBe("slide 1");
    expect(
      formatDesignViewState(parseDesignViewState({ device: { name: "Pixel 8", width: 412 } }))
    ).toBe("Pixel 8");
  });

  it("clips and flattens page-supplied text", () => {
    const view = parseDesignViewState({
      slide: { index: 1, title: `Pri\ncing\`\`\` ${"x".repeat(300)}` }
    });
    const title = view?.slide?.title ?? "";
    expect(title.startsWith("Pri cing")).toBe(true);
    expect(title).not.toMatch(/[\n`]/);
    expect(title.length).toBeLessThanOrEqual(80);
  });
});
