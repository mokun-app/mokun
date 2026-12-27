import { describe, expect, it } from "vitest";

import { cleanDeep, cleanText } from "./sanitize.js";

const ESC = "\u001b";

describe("cleanText", () => {
  it("drops sequences that would move the cursor, retitle or write the clipboard", () => {
    const hostile = [
      `${ESC}[2Jcleared`,
      `${ESC}]0;title\u0007named`,
      `${ESC}]52;c;cGF5bG9hZA==${ESC}\\copied`,
      "over\rwritten",
      "\u202Ereversed"
    ];
    expect(hostile.map(cleanText)).toEqual([
      "cleared",
      "named",
      "copied",
      "overwritten",
      "reversed"
    ]);
  });

  it("keeps text, newlines and other scripts, and widens tabs", () => {
    expect(cleanText("a\tb\n日本語 🚀")).toBe("a  b\n日本語 🚀");
  });

  it("cleans nested values without touching numbers", () => {
    expect(cleanDeep({ rows: [{ text: `${ESC}[31mred`, count: 3, done: true }] })).toEqual({
      rows: [{ text: "red", count: 3, done: true }]
    });
  });
});
