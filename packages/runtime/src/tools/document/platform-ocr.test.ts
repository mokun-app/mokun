import { describe, expect, it } from "vitest";

import { betterRead, OCR_MIN_LINE_PX, readsPoorly, type OcrPageResult } from "./platform-ocr.js";

function page(fields: Partial<OcrPageResult>): OcrPageResult {
  return { page: 1, text: "text", engine: "vision", ...fields };
}

describe("readsPoorly", () => {
  it("keeps judging Latin pages by the known-word share", () => {
    expect(readsPoorly(page({ knownWordShare: 0.22, words: 40, lineHeightPx: 48 }))).toBe(true);
    expect(readsPoorly(page({ knownWordShare: 0.98, words: 40, lineHeightPx: 48 }))).toBe(false);
    expect(readsPoorly(page({ knownWordShare: 0, words: 2, lineHeightPx: 48 }))).toBe(false);
  });

  it("escalates thin lines in scripts the dictionary cannot judge", () => {
    // Chinese / Japanese: 0–3 checkable words; Thai / Korean: share 1.0 on any text.
    const cjk = { knownWordShare: 1, words: 0 };
    expect(readsPoorly(page({ ...cjk, lineHeightPx: 21 }))).toBe(true);
    expect(readsPoorly(page({ knownWordShare: 1, words: 20, lineHeightPx: 27 }))).toBe(true);
    expect(readsPoorly(page({ ...cjk, lineHeightPx: 55 }))).toBe(false);
  });

  it("puts the line floor between the measured thin and normal text", () => {
    expect(readsPoorly(page({ lineHeightPx: OCR_MIN_LINE_PX - 1 }))).toBe(true);
    expect(readsPoorly(page({ lineHeightPx: OCR_MIN_LINE_PX }))).toBe(false);
  });

  it("judges an older helper without line height by the dictionary alone", () => {
    expect(readsPoorly(page({ knownWordShare: 1, words: 0 }))).toBe(false);
    expect(readsPoorly(page({ knownWordShare: 0.3, words: 30 }))).toBe(true);
  });
});

describe("betterRead", () => {
  it("compares line confidence of the two reads when both carry it", () => {
    // A Korean page: the known-word share ties at 1.0, the confidence tells the reads apart.
    const first = page({ text: "a", confidence: 0.19, knownWordShare: 1 });
    const retry = page({ text: "b", confidence: 0.38, knownWordShare: 1 });
    expect(betterRead(first, retry)).toBe(retry);
    expect(betterRead(retry, first)).toBe(retry);
  });

  it("keeps the first read on a tie", () => {
    const first = page({ confidence: 0.5 });
    expect(betterRead(first, page({ confidence: 0.5 }))).toBe(first);
  });

  it("falls back to the known-word share without confidence", () => {
    const first = page({ knownWordShare: 0.4 });
    const retry = page({ knownWordShare: 0.93 });
    expect(betterRead(first, retry)).toBe(retry);
    expect(betterRead(retry, first)).toBe(retry);
  });

  it("prefers a read with text over one without", () => {
    const empty = page({ text: "  ", confidence: 0.9 });
    const read = page({ text: "words", confidence: 0.2 });
    expect(betterRead(empty, read)).toBe(read);
    expect(betterRead(read, empty)).toBe(read);
  });
});
