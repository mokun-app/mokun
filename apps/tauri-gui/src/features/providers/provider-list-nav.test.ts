import { describe, expect, it } from "vitest";
import { isTypeAheadKey, nextListIndex, typeAheadIndex } from "./provider-list-nav.js";

describe("nextListIndex", () => {
  it("moves by arrows, clamps at both ends, jumps with Home and End", () => {
    expect(nextListIndex("ArrowDown", 0, 3)).toBe(1);
    expect(nextListIndex("ArrowDown", 2, 3)).toBe(2);
    expect(nextListIndex("ArrowUp", 0, 3)).toBe(0);
    expect(nextListIndex("Home", 2, 3)).toBe(0);
    expect(nextListIndex("End", 0, 3)).toBe(2);
  });

  it("ignores other keys and an empty list", () => {
    expect(nextListIndex("a", 0, 3)).toBeNull();
    expect(nextListIndex("ArrowDown", 0, 0)).toBeNull();
  });
});

describe("typeAheadIndex", () => {
  const labels = ["All models", "Anthropic", "OpenAI", "OpenRouter", "Splash"];

  it("jumps to the first name with the typed prefix, case-insensitive", () => {
    expect(typeAheadIndex(labels, "sp", 0)).toBe(4);
    expect(typeAheadIndex(labels, "openr", 0)).toBe(3);
  });

  it("steps through names sharing a letter when it repeats, and wraps", () => {
    expect(typeAheadIndex(labels, "o", 0)).toBe(2);
    expect(typeAheadIndex(labels, "oo", 2)).toBe(3);
    expect(typeAheadIndex(labels, "a", 1)).toBe(0);
  });

  it("answers null without a match", () => {
    expect(typeAheadIndex(labels, "zz", 0)).toBeNull();
    expect(typeAheadIndex([], "a", 0)).toBeNull();
  });
});

describe("isTypeAheadKey", () => {
  it("accepts one printable character without a shortcut modifier", () => {
    const base = { ctrlKey: false, metaKey: false, altKey: false };
    expect(isTypeAheadKey({ key: "a", ...base })).toBe(true);
    expect(isTypeAheadKey({ key: "Enter", ...base })).toBe(false);
    expect(isTypeAheadKey({ key: "f", ...base, ctrlKey: true })).toBe(false);
  });
});
