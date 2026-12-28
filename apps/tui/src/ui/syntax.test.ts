import { stripVTControlCharacters } from "node:util";

import { describe, expect, it, vi } from "vitest";

import { createHighlighter } from "./syntax.js";
import { followTerminal } from "./theme.js";

const code = 'const quay = "north";\n// boats\nreturn quay;';

describe("syntax colours", () => {
  it("draws a block plain, then in colour once the language is there", async () => {
    followTerminal({ background: { r: 20, g: 20, b: 20 }, foreground: { r: 230, g: 230, b: 230 } });
    const redraw = vi.fn();
    const highlight = createHighlighter(redraw);
    expect(highlight(code, "ts")).toEqual(code.split("\n"));
    await vi.waitFor(() => expect(redraw).toHaveBeenCalled());
    const shown = highlight(code, "ts");
    expect(shown.join("\n")).not.toBe(code);
    expect(shown.map(stripVTControlCharacters)).toEqual(code.split("\n"));
    // The same block a few letters later.
    const grown = highlight(`${code}\nquay`, "ts");
    expect(grown.slice(0, 3)).toEqual(shown);
    expect(grown[3]).toBe("quay");
  });

  it("leaves a terminal that reports no ground alone", () => {
    followTerminal({});
    expect(createHighlighter(() => {})(code, "ts")).toEqual(code.split("\n"));
  });
});
