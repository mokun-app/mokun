import { describe, expect, it } from "vitest";
import { insertDictation } from "./dictation-insert.js";

describe("insertDictation", () => {
  it("puts the text at the caret, spaced from the words on both sides", () => {
    expect(insertDictation("Please the report", "send me", 6, 6)).toEqual({
      value: "Please send me the report",
      caret: 14
    });
  });

  it("starts an empty draft with no space and appends after the last word", () => {
    expect(insertDictation("", "hello", 0, 0)).toEqual({ value: "hello", caret: 5 });
    expect(insertDictation("Dear Sam,", "thank you", 9, 9)).toEqual({
      value: "Dear Sam, thank you",
      caret: 19
    });
  });

  it("replaces a selection and keeps existing whitespace as the separator", () => {
    expect(insertDictation("Say XXX now", "it again", 4, 7)).toEqual({
      value: "Say it again now",
      caret: 12
    });
    expect(insertDictation("a \nb", "mid", 2, 2)).toEqual({ value: "a mid\nb", caret: 5 });
  });

  it("clamps a selection that is stale after the draft shrank", () => {
    expect(insertDictation("ok", "yes", 40, 90)).toEqual({ value: "ok yes", caret: 6 });
  });
});
