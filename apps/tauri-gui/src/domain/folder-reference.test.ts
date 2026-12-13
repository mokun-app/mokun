import { describe, expect, it } from "vitest";
import { insertFileReference } from "./folder-reference.js";

describe("insertFileReference", () => {
  it("inserts #path and a space at the caret", () => {
    expect(insertFileReference("read  now", { start: 5, end: 5 }, "notes/a.md")).toEqual({
      text: "read #notes/a.md  now",
      caret: 17
    });
  });

  it("starts a word-start reference after text with no space before it", () => {
    expect(insertFileReference("read", { start: 4, end: 4 }, "a.md")).toEqual({
      text: "read #a.md ",
      caret: 11
    });
  });

  it("works on an empty draft and replaces a selection", () => {
    expect(insertFileReference("", { start: 0, end: 0 }, "docs")).toEqual({
      text: "#docs ",
      caret: 6
    });
    expect(insertFileReference("see XXX ok", { start: 4, end: 7 }, "a.md").text).toBe(
      "see #a.md  ok"
    );
  });

  it("quotes a path with whitespace", () => {
    expect(insertFileReference("", { start: 0, end: 0 }, "Kunden/Nordlicht GmbH/A.docx")).toEqual({
      text: '#"Kunden/Nordlicht GmbH/A.docx" ',
      caret: 32
    });
  });

  it("clamps a stale selection to the text", () => {
    expect(insertFileReference("ab ", { start: 99, end: 120 }, "x").text).toBe("ab #x ");
  });
});
