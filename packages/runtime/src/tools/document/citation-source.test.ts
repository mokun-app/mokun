import { describe, expect, it } from "vitest";

import { documentSource } from "./citation-source.js";

describe("documentSource snippet", () => {
  it("keeps 200 code units of Latin text", () => {
    const source = documentSource("/tmp/a.pdf", null, "word ".repeat(100));
    expect(source.snippet).toBe("word ".repeat(100).trim().slice(0, 200));
  });

  it("never splits a ZWJ emoji or a surrogate pair at the cut", () => {
    const family = "👨‍👩‍👧";
    const source = documentSource("/tmp/a.pdf", null, `a${family.repeat(60)}`);
    const snippet = source.snippet!;
    expect(snippet.length).toBeLessThanOrEqual(200);
    expect(snippet.slice(1).split(family).join("")).toBe("");
  });

  it("cuts Japanese and Arabic text on whole characters", () => {
    const ja = documentSource("/tmp/a.pdf", null, "𠮷野家の請求書".repeat(60)).snippet!;
    expect(ja.includes("�")).toBe(false);
    expect(ja.length).toBeLessThanOrEqual(200);
    expect(/[\uD800-\uDBFF]$/.test(ja)).toBe(false);
    const arabic = "مُحَمَّد ".repeat(60).trim();
    const ar = documentSource("/tmp/a.pdf", null, arabic).snippet!;
    expect(arabic.startsWith(ar)).toBe(true);
    expect(/^\p{M}/u.test(arabic.slice(ar.length))).toBe(false);
  });
});
