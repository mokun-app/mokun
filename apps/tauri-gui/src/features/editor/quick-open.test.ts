import { describe, expect, it } from "vitest";
import { highlightRuns } from "../../domain/fuzzy-highlight.js";
import {
  moveSelection,
  pushRecent,
  quickOpenRow,
  removeRecent,
  renameRecent,
  parseQuickOpenQuery
} from "./quick-open.js";

describe("highlightRuns", () => {
  it("groups matched and plain characters with an offset", () => {
    expect(highlightRuns("app.ts", [4, 5, 6], 4)).toEqual([
      { text: "app", match: true },
      { text: ".ts", match: false }
    ]);
    expect(highlightRuns("", [0])).toEqual([]);
  });
});

describe("quickOpenRow", () => {
  it("splits the basename and directory with their own highlights", () => {
    // query "sapp" on "src/app.ts": s(0) a(4) p(5) p(6)
    const row = quickOpenRow("src/app.ts", [0, 4, 5, 6]);
    expect(row.name).toEqual([
      { text: "app", match: true },
      { text: ".ts", match: false }
    ]);
    expect(row.dir).toEqual([
      { text: "s", match: true },
      { text: "rc", match: false }
    ]);
    expect(quickOpenRow("README.md").dir).toEqual([]);
  });
});

describe("recently opened", () => {
  it("keeps most recent first, bounded and de-duplicated", () => {
    let recent = pushRecent([], "a");
    recent = pushRecent(recent, "b");
    recent = pushRecent(recent, "a");
    expect(recent).toEqual(["a", "b"]);
    expect(pushRecent(["x", "y", "z"], "w", 3)).toEqual(["w", "x", "y"]);
  });

  it("follows renames and deletions", () => {
    expect(renameRecent(["src/a.ts", "b.ts"], "src", "lib")).toEqual(["lib/a.ts", "b.ts"]);
    expect(removeRecent(["src/a.ts", "b.ts"], "src")).toEqual(["b.ts"]);
  });
});

describe("moveSelection", () => {
  it("wraps arrows and clamps page jumps", () => {
    expect(moveSelection(0, 3, "ArrowUp")).toBe(2);
    expect(moveSelection(2, 3, "ArrowDown")).toBe(0);
    expect(moveSelection(1, 20, "PageDown")).toBe(9);
    expect(moveSelection(3, 20, "PageUp")).toBe(0);
    expect(moveSelection(3, 20, "End")).toBe(19);
    expect(moveSelection(3, 20, "Home")).toBe(0);
    expect(moveSelection(3, 20, "x")).toBe(3);
    expect(moveSelection(3, 0, "ArrowDown")).toBe(0);
  });
});

describe("parseQuickOpenQuery", () => {
  it("splits a trailing :line, :line:column and :line-line", () => {
    expect(parseQuickOpenQuery("app.ts:12")).toEqual({ term: "app.ts", line: 12 });
    expect(parseQuickOpenQuery(" src/app.ts:12:5 ")).toEqual({ term: "src/app.ts", line: 12 });
    expect(parseQuickOpenQuery("app.ts:12-39")).toEqual({ term: "app.ts", line: 12 });
  });

  it("leaves a Windows drive path and a plain name alone", () => {
    expect(parseQuickOpenQuery("C:\\work\\app.ts")).toEqual({
      term: "C:\\work\\app.ts",
      line: null
    });
    expect(parseQuickOpenQuery("app.ts")).toEqual({ term: "app.ts", line: null });
    expect(parseQuickOpenQuery("app.ts:0")).toEqual({ term: "app.ts:0", line: null });
    expect(parseQuickOpenQuery("app.ts:")).toEqual({ term: "app.ts:", line: null });
  });
});
