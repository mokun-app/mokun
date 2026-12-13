import { describe, expect, it } from "vitest";
import {
  cursorLabel,
  detectEol,
  detectIndentation,
  eolLabel,
  indentLabel,
  saveIndicatorLabel
} from "./editor-status.js";

describe("detectEol", () => {
  it("picks the dominant line ending, defaulting to LF", () => {
    expect(detectEol("a\r\nb\r\nc\n")).toBe("\r\n");
    expect(detectEol("a\nb\r\nc\n")).toBe("\n");
    expect(detectEol("single line")).toBe("\n");
    expect(eolLabel("\r\n")).toBe("CRLF");
    expect(eolLabel("\n")).toBe("LF");
  });
});

describe("detectIndentation", () => {
  it("detects two- and four-space indentation from line deltas", () => {
    expect(detectIndentation("a {\n  b {\n    c;\n  }\n}\n")).toEqual({ kind: "spaces", size: 2 });
    expect(detectIndentation("def f():\n    if x:\n        y\n    z\n")).toEqual({
      kind: "spaces",
      size: 4
    });
  });

  it("detects tabs, ignores JSDoc continuation spaces and falls back", () => {
    expect(detectIndentation("func a() {\n\tb()\n\tif c {\n\t\td()\n\t}\n}\n")).toEqual({
      kind: "tabs",
      size: 2
    });
    expect(
      detectIndentation("/**\n * doc\n * more\n */\nx\n", { kind: "spaces", size: 4 })
    ).toEqual({ kind: "spaces", size: 4 });
    expect(detectIndentation("no indentation here\n")).toEqual({ kind: "spaces", size: 2 });
    expect(indentLabel({ kind: "tabs", size: 4 })).toBe("Tab size: 4");
    expect(indentLabel({ kind: "spaces", size: 2 })).toBe("Spaces: 2");
  });
});

describe("cursorLabel", () => {
  it("renders VS Code-style line/column with selections", () => {
    expect(cursorLabel({ line: 3, column: 7, selectedChars: 0, selectionCount: 1 })).toBe(
      "Ln 3, Col 7"
    );
    expect(cursorLabel({ line: 3, column: 7, selectedChars: 12, selectionCount: 1 })).toBe(
      "Ln 3, Col 7 (12 selected)"
    );
    expect(cursorLabel({ line: 1, column: 1, selectedChars: 6, selectionCount: 3 })).toBe(
      "Ln 1, Col 1 (3 selections, 6 selected)"
    );
  });
});

describe("saveIndicatorLabel", () => {
  it("maps save states to copy", () => {
    expect(saveIndicatorLabel("saving")).toBe("Saving…");
    expect(saveIndicatorLabel("saved")).toBe("Saved");
    expect(saveIndicatorLabel("dirty")).toBe("Unsaved changes");
    expect(saveIndicatorLabel("idle")).toBeNull();
  });
});
