import { describe, expect, it } from "vitest";
import {
  latinEquivalentLength,
  paragraphContaining,
  splitTalkParagraph,
  talkCurrentSpan,
  talkParagraphs,
  talkWordEnd
} from "./talk-lyrics.js";

const ANSWER = "First line is here.\n\n  Second one follows.\nThird.";

describe("talkParagraphs", () => {
  it("splits at line breaks, trims, and drops blank stretches", () => {
    const paragraphs = talkParagraphs(ANSWER);
    expect(paragraphs.map((p) => p.text)).toEqual([
      "First line is here.",
      "Second one follows.",
      "Third."
    ]);
    for (const p of paragraphs) expect(ANSWER.slice(p.start, p.end)).toBe(p.text);
    expect(talkParagraphs("  \n ")).toEqual([]);
  });
});

describe("talkCurrentSpan", () => {
  const text = "Hello there friend. How are you today?";
  it("runs from the last heard chunk to the end of the next one, on word ends", () => {
    expect(talkCurrentSpan(text, [19], 0)).toEqual({ start: 0, end: 19 });
    expect(talkCurrentSpan(text, [19], 19)).toEqual({ start: 19, end: text.length });
    // A boundary inside a word moves on to the word's end.
    expect(talkCurrentSpan(text, [8], 0)).toEqual({ start: 0, end: 11 });
  });

  it("is null once everything is heard", () => {
    expect(talkCurrentSpan(text, [19], text.length)).toBeNull();
  });
});

describe("talkWordEnd / splitTalkParagraph / paragraphContaining", () => {
  it("never cuts a word", () => {
    expect(talkWordEnd("abc def", 1)).toBe(3);
    expect(talkWordEnd("abc def", 4)).toBe(4);
    expect(talkWordEnd("abc", 99)).toBe(3);
  });

  it("splits a paragraph around the span, clamped to it", () => {
    const [, second] = talkParagraphs(ANSWER);
    if (!second) throw new Error("no paragraph");
    const parts = splitTalkParagraph(second, second.start + 7, second.start + 10);
    expect(parts).toEqual({ before: "Second ", within: "one", after: " follows." });
    expect(splitTalkParagraph(second, 0, 3)).toEqual({
      before: "",
      within: "",
      after: "Second one follows."
    });
  });

  it("finds the paragraph a span starts in", () => {
    const paragraphs = talkParagraphs(ANSWER);
    expect(paragraphContaining(paragraphs, 0)).toBe(0);
    expect(paragraphContaining(paragraphs, 25)).toBe(1);
    expect(paragraphContaining(paragraphs, 999)).toBeNull();
  });
});

describe("latinEquivalentLength", () => {
  it("weighs dense scripts three times", () => {
    expect(latinEquivalentLength("a b")).toBe(2);
    expect(latinEquivalentLength("你好")).toBe(6);
    expect(latinEquivalentLength("  ")).toBe(0);
  });
});
