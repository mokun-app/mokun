import { describe, expect, it } from "vitest";

import { formatBytes, ribbonRect } from "./design-generating-ribbon.js";
import { SourceFlow } from "./design-generating-source-flow.js";
import { tokenize, truncateTokens, visibleLines } from "./design-generating-source-text.js";

describe("tokenize", () => {
  it("tints markup tags, attributes, strings and punctuation", () => {
    expect(tokenize('<a href="x">Hi</a>')).toEqual([
      { kind: "punctuation", text: "<" },
      { kind: "tag", text: "a" },
      { kind: "text", text: " " },
      { kind: "attribute", text: "href" },
      { kind: "punctuation", text: "=" },
      { kind: "string", text: '"x"' },
      { kind: "punctuation", text: ">" },
      { kind: "text", text: "Hi" },
      { kind: "punctuation", text: "</" },
      { kind: "tag", text: "a" },
      { kind: "punctuation", text: ">" }
    ]);
  });

  it("tints a selector and a property of a style rule, and a half-streamed line", () => {
    const kinds = tokenize(".card { color: red").map((token) => token.kind);
    expect(kinds).toContain("tag");
    expect(kinds).toContain("attribute");
    expect(tokenize('<div class="ab').at(-1)).toEqual({ kind: "string", text: '"ab' });
  });

  it("truncates a tokenized line to a number of characters", () => {
    const tokens = tokenize("<div>");
    expect(
      truncateTokens(tokens, 3)
        .map((token) => token.text)
        .join("")
    ).toBe("<di");
    expect(truncateTokens(tokens, 0)).toEqual([]);
  });
});

describe("visibleLines", () => {
  it("numbers the lines of a whole source from 1 and keeps the last ones", () => {
    const lines = visibleLines("a\nb\nc\nd", 7, 2);
    expect(lines.map((line) => [line.number, line.text])).toEqual([
      [3, "c"],
      [4, "d"]
    ]);
  });

  it("drops the cut-off first line of a tail and estimates the number of the last", () => {
    const lines = visibleLines("rest\nfull one\nfull two", 3000, 5);
    expect(lines.map((line) => line.text)).toEqual(["full one", "full two"]);
    expect(lines.at(-1)!.number).toBeGreaterThan(2);
  });

  it("gives repeated lines distinct ids, so a sliding window keeps its rows", () => {
    const [first, second] = visibleLines("x\nx", 3, 5);
    expect(first!.id).not.toBe(second!.id);
  });
});

describe("SourceFlow", () => {
  const source = (chars: number, tail: string) => ({ ref: "artifacts/a/index.html", tail, chars });

  it("is empty until a source arrives, then types the new text out over time", () => {
    const flow = new SourceFlow();
    expect(flow.isEmpty).toBe(true);
    const tail = "<html>\n<body>\n<h1>Hello world</h1>";
    flow.advance(source(tail.length, tail), 1);
    expect(flow.isEmpty).toBe(false);
    const early = flow.frame(1.05);
    const late = flow.frame(5);
    expect(early.isTyping).toBe(true);
    expect(late.isTyping).toBe(false);
    expect(late.typedChars).toBe(tail.length);
    expect(late.rows.map((row) => row.tokens.map((token) => token.text).join(""))).toEqual([
      "<html>",
      "<body>",
      "<h1>Hello world</h1>"
    ]);
    expect(late.caret?.column).toBe("<h1>Hello world</h1>".length);
    expect(early.appear).toBeLessThan(late.appear);
  });

  it("scrolls the older rows up as a new line arrives", () => {
    const flow = new SourceFlow();
    flow.advance(source(13, "<html>\n<body>"), 0);
    const before = flow.frame(4);
    flow.advance(source(29, "<html>\n<body>\n<p>New line</p>"), 4);
    const during = flow.frame(4.2);
    const after = flow.frame(8);
    const liftOf = (frame: typeof before, number: number): number =>
      frame.rows.find((row) => row.number === number)!.lift;
    expect(liftOf(before, 2)).toBeCloseTo(0);
    expect(liftOf(after, 2)).toBeCloseTo(1);
    expect(liftOf(during, 2)).toBeGreaterThan(0);
    expect(liftOf(during, 2)).toBeLessThan(1);
  });

  it("ignores an unchanged source", () => {
    const flow = new SourceFlow();
    flow.advance(source(5, "<p>x"), 0);
    const frame = flow.frame(3);
    flow.advance(source(5, "<p>x"), 2);
    expect(flow.frame(3)).toEqual(frame);
  });
});

describe("ribbon", () => {
  it("sits on the sheet's right third, or along its bottom when the sheet is narrow", () => {
    const wide = ribbonRect({ x: 0, y: 0, width: 800, height: 500 });
    expect(wide.x + wide.width).toBe(800 - 12);
    expect(wide.height).toBe(500 - 24);
    const narrow = ribbonRect({ x: 0, y: 0, width: 400, height: 250 });
    expect(narrow.width).toBe(400 - 24);
    expect(narrow.y + narrow.height).toBe(250 - 12);
  });

  it("writes sizes like the Mac in decimal units", () => {
    expect(formatBytes(0)).toBe("0 bytes");
    expect(formatBytes(999)).toBe("999 bytes");
    expect(formatBytes(1500)).toBe("1.5 KB");
    expect(formatBytes(16000)).toBe("16 KB");
    expect(formatBytes(2_400_000)).toBe("2.4 MB");
  });
});
