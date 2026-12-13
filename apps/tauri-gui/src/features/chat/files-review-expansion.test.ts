import { describe, expect, it } from "vitest";
import {
  allExpanded,
  defaultExpandedPaths,
  splitChangedPath,
  toggleAllExpanded,
  toggleExpandedPath
} from "./files-review-expansion.js";

describe("files review expansion", () => {
  it("expands a lone file and collapses several by default", () => {
    expect([...defaultExpandedPaths(["src/a.ts"])]).toEqual(["src/a.ts"]);
    expect(defaultExpandedPaths(["a", "b"]).size).toBe(0);
    expect(defaultExpandedPaths([]).size).toBe(0);
  });

  it("toggles one path without mutating the input", () => {
    const start = new Set(["a"]);
    const opened = toggleExpandedPath(start, "b");
    expect([...opened].sort()).toEqual(["a", "b"]);
    expect([...toggleExpandedPath(opened, "a")]).toEqual(["b"]);
    expect([...start]).toEqual(["a"]);
  });

  it("expands all, then collapses all", () => {
    const paths = ["a", "b"];
    const opened = toggleAllExpanded(paths, new Set(["a"]));
    expect(allExpanded(paths, opened)).toBe(true);
    expect(toggleAllExpanded(paths, opened).size).toBe(0);
    expect(allExpanded([], new Set())).toBe(false);
  });

  it("splits the directory from the file name", () => {
    expect(splitChangedPath("src/ui/a.ts")).toEqual({ name: "a.ts", directory: "src/ui" });
    expect(splitChangedPath("a.ts")).toEqual({ name: "a.ts", directory: "" });
    expect(splitChangedPath("src\\a.ts")).toEqual({ name: "a.ts", directory: "src" });
  });
});
