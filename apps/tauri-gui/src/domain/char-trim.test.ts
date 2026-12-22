import { describe, expect, it } from "vitest";

import { trimEnds, trimLeading, trimTrailing } from "./char-trim.js";

describe("char-trim (Tauri)", () => {
  it("drops only the runs that end the text", () => {
    expect(trimTrailing("https://a.example/x?!.,", ".,;:!?")).toBe("https://a.example/x");
    expect(trimTrailing("a,b", ",")).toBe("a,b");
    expect(trimTrailing(",,,", ",")).toBe("");
    expect(trimLeading("--a-b--", "-")).toBe("a-b--");
    expect(trimEnds("--a-b--", "-")).toBe("a-b");
    expect(trimEnds("----", "-")).toBe("");
  });

  it("also drops white space inside the run when asked", () => {
    expect(trimTrailing("Done . .\u00a0\n", ".", true)).toBe("Done");
    expect(trimTrailing("Done . .", ".")).toBe("Done . ");
    expect(trimEnds(' "quoted" ', '"', true)).toBe("quoted");
  });

  it("is linear on a long run that does not end the text", () => {
    const text = `a${"-".repeat(200_000)}a`;
    const start = performance.now();
    expect(trimEnds(text, "-")).toBe(text);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
