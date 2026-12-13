import { describe, expect, it } from "vitest";
import { highlightParts } from "./search-palette-highlight.js";

describe("highlightParts", () => {
  it("splits a string at the matched ranges", () => {
    expect(
      highlightParts("Tomato beds and tomato seeds", [
        [0, 6],
        [16, 22]
      ])
    ).toEqual([
      { text: "Tomato", matched: true },
      { text: " beds and ", matched: false },
      { text: "tomato", matched: true },
      { text: " seeds", matched: false }
    ]);
  });

  it("returns the whole text when there is nothing to mark", () => {
    expect(highlightParts("abc", undefined)).toEqual([{ text: "abc", matched: false }]);
    expect(highlightParts("abc", [])).toEqual([{ text: "abc", matched: false }]);
  });

  it("reads offsets as UTF-16 code units, so an emoji counts two", () => {
    expect(highlightParts("🍅 tomato", [[3, 9]])).toEqual([
      { text: "🍅 ", matched: false },
      { text: "tomato", matched: true }
    ]);
  });

  it("ignores ranges that do not fit the text or cut a surrogate pair", () => {
    expect(highlightParts("abc", [[1, 9]])).toEqual([{ text: "abc", matched: false }]);
    expect(highlightParts("🍅x", [[1, 3]])).toEqual([{ text: "🍅x", matched: false }]);
    expect(highlightParts("🍅x", [[0, 1]])).toEqual([{ text: "🍅x", matched: false }]);
  });
});
