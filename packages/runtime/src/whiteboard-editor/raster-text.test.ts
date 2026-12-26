import { describe, expect, it } from "vitest";
import { drawText, layoutText } from "./raster-text.js";
import { base, g } from "./test-support/fake-canvas-context.js";

describe("layoutText across scripts", () => {
  it("wraps text written without spaces and cuts a word wider than the line", () => {
    // 5 px per char at 10 px: a 30 px line holds six characters.
    for (const text of [
      "東京は日本の首都です人口は多い",
      "Привет большой мир сегодня",
      "مدينة كبيرة جدا في العالم"
    ]) {
      const lines = layoutText(g(), text, 30, base);
      expect(lines.length).toBeGreaterThan(1);
      for (const line of lines) expect(line.width).toBeLessThanOrEqual(30);
    }
    const word = layoutText(g(), "x".repeat(20), 30, base);
    expect(word.map((line) => line.pieces.map((piece) => piece.text).join("")).join("")).toBe(
      "x".repeat(20)
    );
    expect(word.length).toBeGreaterThan(1);
  });
});

describe("layoutText", () => {
  it("measures a partial bold run in its own font and keeps marks per piece", () => {
    const lines = layoutText(
      g(),
      { text: "ab cd ef", marks: [{ start: 3, end: 5, mark: "bold" }] },
      1000,
      base
    );
    expect(lines).toHaveLength(1);
    const pieces = lines[0]!.pieces.map((piece) => ({
      text: piece.text,
      bold: piece.marks.has("bold"),
      width: piece.width
    }));
    expect(pieces).toEqual([
      { text: "ab ", bold: false, width: 15 },
      { text: "cd", bold: true, width: 12 },
      { text: " ef", bold: false, width: 15 }
    ]);
    expect(lines[0]!.pieces[1]!.font).toBe("700 10px Test");
    expect(lines[0]!.width).toBe(42);
  });

  it("wraps across styled runs and trims the line end", () => {
    // 5 px per char at 10 px: "aaa " is 20 px, so "bbb" (35 px total) overflows a 30 px line.
    const lines = layoutText(
      g(),
      { text: "aaa bbb ccc", marks: [{ start: 4, end: 11, mark: "italic" }] },
      30,
      base
    );
    expect(lines.map((line) => line.pieces.map((piece) => piece.text).join("|"))).toEqual([
      "aaa",
      "bbb",
      "ccc"
    ]);
    expect(lines[0]!.width).toBe(15);
    expect(lines[1]!.pieces[0]!.font).toBe("italic 400 10px Test");
  });

  it("splits paragraphs on newlines inside a run and prefixes list items", () => {
    expect(
      layoutText(g(), { text: "a\nb", marks: [{ start: 0, end: 3, mark: "bold" }] }, 100, base)
    ).toHaveLength(2);
    const list = layoutText(
      g(),
      { text: "one\n\ntwo", list: "number", marks: [{ start: 5, end: 8, mark: "bold" }] },
      1000,
      base
    );
    expect(list.map((line) => line.pieces.map((piece) => piece.text).join(""))).toEqual([
      "1.  one",
      "2.  two"
    ]);
    expect(list[1]!.pieces[1]!.marks.has("bold")).toBe(true);
  });
});

describe("drawText", () => {
  it("draws each run with its font and underlines a partial link in the text color", () => {
    const ctx = g();
    drawText(
      ctx,
      { text: "go here now", marks: [{ start: 3, end: 7, mark: "link", href: "https://x.test" }] },
      { x: 0, y: 0, width: 1000, height: 100 },
      base
    );
    const texts = ctx.ops
      .filter((op) => op.op === "fillText")
      .map((op) => [op.args[0], op.args[1]]);
    expect(texts).toEqual([
      ["go ", 0],
      ["here", 15],
      [" now", 35]
    ]);
    const rules = ctx.ops.filter((op) => op.op === "fillRect");
    expect(rules).toHaveLength(1);
    expect(rules[0]!.args[0]).toBe(15);
    expect(rules[0]!.args[2]).toBe(20);
    expect(rules[0]!.fillStyle).toBe("#123456");
  });

  it("aligns each line by its measured width and applies tracking as letter spacing", () => {
    const ctx = g();
    drawText(
      ctx,
      "abcd",
      { x: 10, y: 0, width: 100, height: 20 },
      { ...base, align: "right", tracking: 0.1 }
    );
    const text = ctx.ops.find((op) => op.op === "fillText")!;
    expect(text.args[1]).toBe(10 + 100 - 20);
    expect(text.letterSpacing).toBe("1px");
  });
});
