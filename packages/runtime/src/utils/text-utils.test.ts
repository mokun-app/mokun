import { describe, expect, it } from "vitest";

import {
  decodeUriComponentOrRaw,
  numericCore,
  removeSpans,
  trimTrailing,
  truncate,
  truncateStart,
  truncateTrimmed,
  truncateUtf8Bytes,
  truncateWithin
} from "./text-utils.js";

describe("numericCore", () => {
  it.each([
    ["1 234,56 €", "1234,56", false],
    ["1 234,56", "1234,56", false],
    ["CHF 1’234.50", "1234.50", false],
    ["₹1,23,45,678", "12345678", false],
    ["1,23,45,678.50", "12345678.50", false],
    ["△1,200", "-1,200", false],
    ["▲ 300円", "-300", false],
    ["−5 %", "-5", true],
    ["R$ 1.234,56", "1.234,56", false],
    ["1.234 kr", "1.234", false],
    ["100 zł", "100", false],
    ["5000원", "5000", false],
    ["１２，０００円", "12,000", false],
    ["٣٬٤٥٠", "3,450", false],
    ["€-5", "-5", false]
  ])("%s → %s", (input, text, percent) => {
    expect(numericCore(input)).toEqual({ text, percent });
  });

  it.each(["Q3 2026", "12 kg", "abc", "1.", "0049 170 1234567", ""])(
    "%s is not one figure",
    (input) => {
      expect(numericCore(input)).toBeNull();
    }
  );
});

describe("truncate", () => {
  it("returns short text unchanged", () => {
    expect(truncate("abc", 3)).toBe("abc");
  });

  it("appends the model-facing marker by default and honours a custom suffix", () => {
    expect(truncate("abcdef", 3)).toBe("abc… [truncated]");
    expect(truncate("abcdef", 3, "…")).toBe("abc…");
    expect(truncate("abcdef", 3, "")).toBe("abc");
  });

  it("never cuts inside a grapheme cluster", () => {
    const family = "👨‍👩‍👧";
    const cut = truncate(`${family}${family}`, family.length + 2, "");
    expect(cut === family || cut === `${family}${family}`).toBe(true);
  });
});

describe("truncateTrimmed", () => {
  it("trims first and ends on a bare ellipsis", () => {
    expect(truncateTrimmed("  abcdef \n", 3)).toBe("abc…");
    expect(truncateTrimmed("  abc \n", 3)).toBe("abc");
  });
});

describe("decodeUriComponentOrRaw", () => {
  it("decodes escapes and keeps a reference with a stray percent sign as written", () => {
    expect(decodeUriComponentOrRaw("my%20pic%C3%A4.png")).toBe("my picä.png");
    expect(decodeUriComponentOrRaw("100%.png")).toBe("100%.png");
    expect(decodeUriComponentOrRaw("a%E0%A4%A.png")).toBe("a%E0%A4%A.png");
  });
});

describe("truncateUtf8Bytes", () => {
  const bytes = (text: string) => Buffer.byteLength(text);

  it("returns text that already fits, whatever the script", () => {
    expect(truncateUtf8Bytes("abc", 3)).toBe("abc");
    expect(truncateUtf8Bytes("日本語", 9)).toBe("日本語");
  });

  it("cuts by bytes, not characters", () => {
    expect(truncateUtf8Bytes("abcdef", 4)).toBe("abcd");
    // Three bytes per glyph: two glyphs fit in 7 bytes, the third does not.
    expect(truncateUtf8Bytes("日本語", 7)).toBe("日本");
    expect(truncateUtf8Bytes("日本語", 7, "…")).toBe("日本…");
  });

  it("never splits a surrogate pair or a ZWJ sequence", () => {
    const family = "👨‍👩‍👧";
    const text = `ab${family}${family}`;
    for (let max = 0; max <= bytes(text); max += 1) {
      const cut = truncateUtf8Bytes(text, max);
      expect(bytes(cut)).toBeLessThanOrEqual(max);
      expect(text.startsWith(cut)).toBe(true);
      expect(["", "a", "ab", `ab${family}`, text]).toContain(cut);
    }
  });

  it("stays within the budget for text of mixed byte density", () => {
    const text = `${"x".repeat(5_000)}${"語".repeat(5_000)}${"😀".repeat(2_000)}`;
    for (const max of [1, 100, 4_999, 12_345, 40_000]) {
      expect(bytes(truncateUtf8Bytes(text, max))).toBeLessThanOrEqual(max);
    }
    expect(bytes(truncateUtf8Bytes(text, 12_345))).toBeGreaterThan(12_345 - 8);
  });
});

describe("truncateStart", () => {
  it("keeps the end of a log and marks the cut", () => {
    expect(truncateStart("abcdefghij", 4)).toBe("…ghij");
    expect(truncateStart("short", 10)).toBe("short");
  });

  it("does not split a grapheme at the cut", () => {
    const text = `${"x".repeat(10)}👍🏽tail`;
    const cut = truncateStart(text, 7);
    expect(cut.endsWith("👍🏽tail")).toBe(true);
    expect(cut.startsWith("…")).toBe(true);
  });
});

describe("truncateWithin", () => {
  it("keeps text that fits and counts the ellipsis in the budget", () => {
    expect(truncateWithin("abcde", 5)).toBe("abcde");
    expect(truncateWithin("abcdef", 5)).toBe("abcd…");
    expect(truncateWithin("abcdef", 5)).toHaveLength(5);
  });
});

describe("trimTrailing", () => {
  it("drops only the run that ends the text", () => {
    expect(trimTrailing("https://a.example/x?!.,", ".,;:!?")).toBe("https://a.example/x");
    expect(trimTrailing("a,b", ",")).toBe("a,b");
    expect(trimTrailing(",,,", ",")).toBe("");
  });
});

describe("removeSpans", () => {
  const strip = (text: string) => removeSpans(text, /<style\b/gi, /<\/style\b[^<>]*>/gi);

  it("removes every closed span and keeps one that never closes", () => {
    expect(strip("a<style>x</style>b<STYLE media=print>y</Style >c")).toBe("abc");
    expect(strip("a<style>x</style>b<style>rest")).toBe("ab<style>rest");
    expect(strip("plain </style>")).toBe("plain </style>");
  });

  it("puts the replacement where a span was", () => {
    const swap = (text: string) =>
      removeSpans(text, /<style\b/gi, /<\/style\b[^<>]*>/gi, (span) => `[${span.length}]`);
    expect(swap("a<style>x</style>b<style>rest")).toBe("a[16]b<style>rest");
  });
});
