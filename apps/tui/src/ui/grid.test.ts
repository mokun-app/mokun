import { describe, expect, it } from "vitest";

import { band, selectedText } from "./grid.js";
import { followTerminal } from "./theme.js";

const plain = (rows: string[]) => rows.map((row) => row.replace(/\u001b\[[0-9;]*m/g, ""));

describe("band", () => {
  it("has half a row of its ground above and below", () => {
    followTerminal({ background: { r: 20, g: 20, b: 20 }, foreground: { r: 230, g: 230, b: 230 } });
    expect(plain(band(["Hello"], 10))).toEqual(["▄".repeat(10), "  Hello   ", "▀".repeat(10)]);
  });

  it("is marked by a bar where the terminal's ground is unknown", () => {
    followTerminal({});
    expect(plain(band(["Hello"], 10))).toEqual(["", "▎ Hello   ", ""]);
  });
});

describe("selectedText", () => {
  it("leaves out the chat's indent and the edges of a band", () => {
    expect(selectedText("▄▄▄▄\n  Question\n▀▀▀▀\n\n  if (a) {\n    b();\n  }")).toBe(
      "Question\n\nif (a) {\n  b();\n}"
    );
  });

  it("keeps the indent of a selection that starts inside a row", () => {
    expect(selectedText("(a) {\n    b();\n  }")).toBe("(a) {\n  b();\n}");
    expect(selectedText("one\ntwo")).toBe("one\ntwo");
  });
});
