import { stripVTControlCharacters } from "node:util";

import { describe, expect, it } from "vitest";

import { ReaderPanel, type ReaderOptions } from "./reader.js";

const UP = "\u001b[A";
const END = "\u001b[F";

/** A reader over `count` numbered lines, in a terminal that leaves room for ten. */
function reader(count: number, options: Partial<ReaderOptions> = {}) {
  let lines = count;
  const panel = new ReaderPanel(
    {
      title: "Log",
      lines: () => Array.from({ length: lines }, (_, at) => `line ${at + 1}.`),
      ...options
    },
    () => {},
    () => 18
  );
  const shown = () => panel.render(40).map(stripVTControlCharacters).join("\n");
  return { panel, shown, grow: (by: number) => void (lines += by) };
}

describe("reader", () => {
  it("follows what arrives, rests once scrolled up, and follows again from the end", () => {
    const { panel, shown, grow } = reader(20, { end: true });
    expect(shown()).toContain("line 20.");
    grow(5);
    expect(shown()).toContain("line 25.");
    panel.handleInput(UP);
    grow(5);
    expect(shown()).not.toContain("line 25.");
    panel.handleInput(END);
    grow(5);
    expect(shown()).toContain("line 35.");
  });

  it("stays where it is while something under the pointer opens", () => {
    const { panel, shown, grow } = reader(20, { end: true });
    const before = shown();
    panel.hold();
    grow(10);
    expect(shown()).toBe(before);
  });

  it("hands the mouse on in the text's own rows, and says when it is elsewhere", () => {
    const rows: Array<number | null> = [];
    const { panel, shown } = reader(20, {
      end: true,
      head: () => ["Running", ""],
      pointer: (event) => void rows.push(event && event.y)
    });
    const text = shown().split("\n");
    const at = (y: number) =>
      panel.handleMouse({ type: "move", x: 4, y } as Parameters<typeof panel.handleMouse>[0]);
    at(text.findIndex((row) => row.includes("line 15.")));
    at(text.findIndex((row) => row.includes("Running")));
    expect(rows).toEqual([14, null]);
  });

  it("keeps its height while there is little to read", () => {
    const { shown, grow } = reader(1, { steady: true });
    const before = shown().split("\n").length;
    grow(30);
    expect(shown().split("\n")).toHaveLength(before);
  });
});
