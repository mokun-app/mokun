import { describe, expect, it } from "vitest";

import { cleanText, forDisplay, original } from "./sanitize.js";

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
});

describe("forDisplay", () => {
  it("cleans a copy and leaves what the runtime sent untouched", () => {
    const sent = { rows: [{ text: `${ESC}[31mred\tdot`, count: 3, done: true }] };
    const copy = forDisplay(sent);
    expect(copy).toEqual({ rows: [{ text: "red  dot", count: 3, done: true }] });
    expect(sent.rows[0]!.text).toBe(`${ESC}[31mred\tdot`);
    expect(original(copy)).toBe(sent);
    expect(original(copy.rows[0])).toBe(sent.rows[0]);
  });

  it("keeps identity for clean data and for a part it has cleaned before", () => {
    const clean = { a: ["x"] };
    expect(forDisplay(clean)).toBe(clean);
    const row = { text: "a\tb" };
    expect(forDisplay([row])[0]).toBe(forDisplay({ row }).row);
  });
});
