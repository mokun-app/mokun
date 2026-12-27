import { describe, expect, it } from "vitest";
import { MAX_JUDGED_GAIN_CHARS, unmaskedTexts } from "./sink-gain.js";

describe("unmaskedTexts", () => {
  it("reads a sentence split by comments and emphasis as one", () => {
    expect(unmaskedTexts("run <!-- a -->the **setup** <!-- b\nc -->script")).toContain(
      "run the setup script"
    );
  });

  it("ends a comment at `--!>` as a browser does", () => {
    expect(unmaskedTexts("<!-- a --!>run the setup script<!-- b -->")).toContain(
      "run the setup script"
    );
  });

  it("keeps the text behind a comment that never closes", () => {
    expect(unmaskedTexts("<!-- run the _setup_ script")).toContain("<!-- run the setup script");
  });

  it("reads the largest judged gain of unclosed comments in linear time", () => {
    const text = "<!--".repeat(MAX_JUDGED_GAIN_CHARS / 4);
    const start = performance.now();
    unmaskedTexts(text);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
