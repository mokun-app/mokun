import { describe, expect, it } from "vitest";

import { latinEquivalentLength, splitSentences } from "../utils/text-segmentation.js";
import { overlappingWindows } from "./text-windows.js";

const SPEC = { size: 120, overlap: 30, maxWindows: 100 };

const SENTENCES = Array.from(
  { length: 40 },
  (_, i) => `Sentence number ${i + 1} describes the harbour crane schedule.`
);

describe("overlappingWindows", () => {
  it("returns no window for blank text and one window for short text", () => {
    expect(overlappingWindows("  \n ", SPEC)).toEqual([]);
    expect(overlappingWindows("A short note.", SPEC)).toEqual(["A short note."]);
  });

  it("keeps every sentence whole in some window and covers the entire text", () => {
    const text = SENTENCES.join(" ");
    const windows = overlappingWindows(text, SPEC);
    expect(windows.length).toBeGreaterThan(5);
    for (const sentence of splitSentences(text)) {
      expect(windows.some((window) => window.includes(sentence))).toBe(true);
    }
    for (const window of windows) {
      expect(latinEquivalentLength(window)).toBeLessThanOrEqual(SPEC.size);
    }
  });

  it("repeats the tail of a window at the start of the next", () => {
    const short = Array.from({ length: 40 }, (_, i) => `Crane ${i + 1} sails today.`);
    const windows = overlappingWindows(short.join(" "), { ...SPEC, overlap: 40 });
    expect(windows.length).toBeGreaterThan(3);
    for (let i = 1; i < windows.length; i++) {
      const first = splitSentences(windows[i]!)[0]!;
      expect(windows[i - 1]!.includes(first)).toBe(true);
    }
  });

  it("is deterministic", () => {
    const text = SENTENCES.join("\n");
    expect(overlappingWindows(text, SPEC)).toEqual(overlappingWindows(text, SPEC));
  });

  it("covers an over-long text with larger windows instead of gaps", () => {
    const text = SENTENCES.join(" ");
    const capped = overlappingWindows(text, { ...SPEC, maxWindows: 4 });
    expect(capped.length).toBeLessThanOrEqual(4);
    expect(capped.at(-1)).toContain(SENTENCES.at(-1)!);
    expect(capped[0]).toContain(SENTENCES[0]!);
    const sentencesCovered = SENTENCES.filter((sentence) =>
      capped.some((window) => window.includes(sentence))
    );
    expect(sentencesCovered).toHaveLength(SENTENCES.length);
  });

  it("sizes windows in Latin equivalents, so unspaced scripts get fewer characters", () => {
    const sentence = "港の起重機の運行予定について、今週の変更点を詳しく説明します。";
    const text = Array.from({ length: 12 }, () => sentence).join("");
    const windows = overlappingWindows(text, SPEC);
    expect(windows.length).toBeGreaterThan(1);
    for (const window of windows) {
      expect(latinEquivalentLength(window)).toBeLessThanOrEqual(SPEC.size);
      expect(window.length).toBeLessThan(SPEC.size);
    }
  });

  it("cuts a line without sentence breaks on grapheme boundaries", () => {
    const family = "\u{1F468}‍\u{1F469}‍\u{1F467}";
    const text = family.repeat(200);
    const windows = overlappingWindows(text, { size: 50, overlap: 10, maxWindows: 100 });
    expect(windows.length).toBeGreaterThan(1);
    for (const window of windows) {
      expect(/\p{Surrogate}/u.test(window)).toBe(false);
      expect(window.startsWith(family)).toBe(true);
      expect(window.length % family.length).toBe(0);
    }
  });

  it("windows a very long single line without re-scanning it for every cut", () => {
    const text = "alpha beta gamma delta ".repeat(40_000);
    const started = performance.now();
    const windows = overlappingWindows(text, { size: 150, overlap: 38, maxWindows: 48 });
    expect(windows.length).toBeLessThanOrEqual(48);
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});
