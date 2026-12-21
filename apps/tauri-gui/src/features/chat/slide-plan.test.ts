import { describe, expect, it } from "vitest";
import { slideKeep, slideTokens } from "./slide-plan.js";

const words = (text: string): string[] => slideTokens([{ text }]).map((token) => token.text);

describe("slideKeep", () => {
  it("keeps the words equal at both ends", () => {
    expect(slideKeep(words("Reading 3 files now"), words("Reading 12 files now"), true)).toEqual({
      head: 2,
      tail: 4
    });
  });
  it("keeps nothing when the line switches kind", () => {
    expect(slideKeep(words("Reading files"), words("Read files"), false)).toEqual({
      head: 0,
      tail: 0
    });
  });
  it("keeps all of an unchanged line at the start", () => {
    const same = words("Worked 9 s");
    expect(slideKeep(same, same, true)).toEqual({ head: same.length, tail: 0 });
  });
});

describe("slideTokens", () => {
  it("colours a token by the segment it starts in", () => {
    const tokens = slideTokens([{ text: "Read" }, { text: ", Grep", color: "red" }]);
    expect(tokens.map((token) => token.text).join("")).toBe("Read, Grep");
    expect(tokens.find((token) => token.text === "Grep")?.color).toBe("red");
    expect(tokens.find((token) => token.text === "Read,")?.color).toBeUndefined();
  });
});
