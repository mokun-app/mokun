import { describe, expect, it } from "vitest";

import { readImportWarnings } from "./design-import-notes.js";

describe("readImportWarnings", () => {
  it("keeps the runtime's sentences with their codes and drops what has no text", () => {
    expect(
      readImportWarnings([
        { code: "vector_pictures", args: { count: 1 }, text: "  Kept as assets only.  " },
        { code: "empty", text: "   " },
        { code: "no_text" },
        { text: "No code" },
        "not a note",
        null
      ])
    ).toEqual([
      { code: "vector_pictures", text: "Kept as assets only." },
      { code: "", text: "No code" }
    ]);
  });

  it("reads an absent or malformed list as no notes", () => {
    expect(readImportWarnings(undefined)).toEqual([]);
    expect(readImportWarnings("a string")).toEqual([]);
    expect(readImportWarnings({ text: "x" })).toEqual([]);
  });
});
