import { describe, expect, it } from "vitest";
import {
  changedFolders,
  createTargetDir,
  directoriesToRefresh,
  flattenVisible,
  inheritedGitStatus,
  moveDestination,
  remapExpanded,
  renameSelection,
  sortEntries,
  treeKeyAction,
  typeAheadMatch,
  undoPathOf,
  validateEntryName,
  withoutSubtree,
  type DirListing,
  type TreeEntry
} from "./explorer-tree.js";

const file = (path: string): TreeEntry => ({
  path,
  name: path.split("/").pop() ?? path,
  isDirectory: false
});
const dir = (path: string): TreeEntry => ({ ...file(path), isDirectory: true });
const ready = (entries: TreeEntry[]): DirListing => ({ status: "ready", entries });

const cache = new Map<string, DirListing>([
  ["", ready([dir("src"), dir("docs"), file("README.md")])],
  ["src", ready([dir("src/lib"), file("src/main.ts"), file("src/app.ts")])],
  ["src/lib", ready([file("src/lib/util.ts")])]
]);

describe("sortEntries", () => {
  it("puts folders first, sorts naturally and case-insensitively, hides OS litter", () => {
    const sorted = sortEntries([
      file("b.ts"),
      file(".DS_Store"),
      file("A10.ts"),
      dir("zeta"),
      file("a2.ts"),
      dir("Alpha")
    ]);
    expect(sorted.map((entry) => entry.name)).toEqual(["Alpha", "zeta", "a2.ts", "A10.ts", "b.ts"]);
  });
});

describe("flattenVisible", () => {
  it("walks expanded folders depth-first with depth + parent", () => {
    const rows = flattenVisible(cache, new Set(["src", "src/lib"]));
    expect(rows.map((row) => [row.path, row.depth, row.parent, row.isExpanded])).toEqual([
      ["src", 0, "", true],
      ["src/lib", 1, "src", true],
      ["src/lib/util.ts", 2, "src/lib", false],
      ["src/main.ts", 1, "src", false],
      ["src/app.ts", 1, "src", false],
      ["docs", 0, "", false],
      ["README.md", 0, "", false]
    ]);
    expect(flattenVisible(cache, new Set())).toHaveLength(3);
  });
});

describe("treeKeyAction", () => {
  const rows = flattenVisible(cache, new Set(["src"]));
  it("moves with arrows and jumps with Home/End", () => {
    expect(treeKeyAction(rows, null, "ArrowDown")).toEqual({ kind: "select", path: "src" });
    expect(treeKeyAction(rows, "src", "ArrowDown")).toEqual({ kind: "select", path: "src/lib" });
    expect(treeKeyAction(rows, "src", "ArrowUp")).toEqual({ kind: "select", path: "src" });
    expect(treeKeyAction(rows, "src/app.ts", "End")).toEqual({
      kind: "select",
      path: "README.md"
    });
    expect(treeKeyAction(rows, "README.md", "Home")).toEqual({ kind: "select", path: "src" });
    expect(treeKeyAction(rows, "README.md", "ArrowDown")).toEqual({
      kind: "select",
      path: "README.md"
    });
  });

  it("expands, steps in, collapses and climbs with ←/→", () => {
    expect(treeKeyAction(rows, "src/lib", "ArrowRight")).toEqual({
      kind: "expand",
      path: "src/lib"
    });
    expect(treeKeyAction(rows, "src", "ArrowRight")).toEqual({ kind: "select", path: "src/lib" });
    expect(treeKeyAction(rows, "src", "ArrowLeft")).toEqual({ kind: "collapse", path: "src" });
    expect(treeKeyAction(rows, "src/main.ts", "ArrowLeft")).toEqual({
      kind: "select",
      path: "src"
    });
    expect(treeKeyAction(rows, "README.md", "ArrowLeft")).toEqual({ kind: "none" });
    expect(treeKeyAction(rows, "README.md", "ArrowRight")).toEqual({ kind: "none" });
    expect(treeKeyAction([], null, "ArrowDown")).toEqual({ kind: "none" });
  });
});

describe("typeAheadMatch", () => {
  const rows = flattenVisible(cache, new Set(["src"]));
  it("finds the next row by name prefix, wrapping, and cycles repeated letters", () => {
    expect(typeAheadMatch(rows, null, "m")).toBe("src/main.ts");
    expect(typeAheadMatch(rows, "src/main.ts", "ma")).toBe("src/main.ts");
    expect(typeAheadMatch(rows, "README.md", "s")).toBe("src");
    expect(typeAheadMatch(rows, "src", "s")).toBe("src");
    expect(typeAheadMatch(rows, "src/lib", "l")).toBe("src/lib");
    expect(typeAheadMatch(rows, null, "zzz")).toBeNull();
  });
});

describe("git decorations", () => {
  const status = { "src/lib/util.ts": " M", "build/": "!!", "new/": "??", "gone.ts": "D " };
  it("marks ancestor folders of changed files, never ignored ones", () => {
    expect([...changedFolders(status)].sort()).toEqual(["src", "src/lib"]);
  });
  it("inherits untracked / ignored status from reported directories", () => {
    expect(inheritedGitStatus("build/out/a.js", status)).toBe("!!");
    expect(inheritedGitStatus("new/file.ts", status)).toBe("??");
    expect(inheritedGitStatus("new", status)).toBe("??");
    expect(inheritedGitStatus("src/lib/util.ts", status)).toBe(" M");
    expect(inheritedGitStatus("src/lib/other.ts", status)).toBeUndefined();
  });
});

describe("inline naming", () => {
  it("targets the selected folder, the selected file's folder, or root", () => {
    expect(createTargetDir(dir("src"))).toBe("src");
    expect(createTargetDir(file("src/a.ts"))).toBe("src");
    expect(createTargetDir(null)).toBe("");
  });

  it("validates names", () => {
    const siblings = ["main.ts", "lib"];
    expect(validateEntryName("  ", { siblings })).toMatch(/must be provided/);
    expect(validateEntryName("/abs", { siblings })).toMatch(/slash/);
    expect(validateEntryName("a\\b", { siblings })).toMatch(/backslash/);
    expect(validateEntryName("../x", { siblings })).toMatch(/segments/);
    expect(validateEntryName("a//b", { siblings })).toMatch(/empty segment/);
    expect(validateEntryName("Main.ts", { siblings })).toMatch(/already exists/);
    expect(validateEntryName("nested/new.ts", { siblings })).toBeNull();
    expect(validateEntryName("fresh.ts", { siblings })).toBeNull();
    expect(validateEntryName("main.ts", { siblings, currentName: "main.ts" })).toBeNull();
    expect(validateEntryName("Main.ts", { siblings, currentName: "main.ts" })).toBeNull();
    expect(validateEntryName("lib", { siblings, currentName: "main.ts" })).toMatch(/exists/);
  });

  it("selects the basename without extension for rename", () => {
    expect(renameSelection("main.test.ts", false)).toEqual([0, 9]);
    expect(renameSelection(".env", false)).toEqual([0, 4]);
    expect(renameSelection("src.v2", true)).toEqual([0, 6]);
  });
});

describe("moves and expansion bookkeeping", () => {
  it("computes drop destinations and refuses self-nesting or no-op drops", () => {
    expect(moveDestination(file("src/a.ts"), "docs")).toBe("docs/a.ts");
    expect(moveDestination(file("src/a.ts"), "")).toBe("a.ts");
    expect(moveDestination(file("src/a.ts"), "src")).toBeNull();
    expect(moveDestination(dir("src"), "src/lib")).toBeNull();
    expect(moveDestination(dir("src"), "src")).toBeNull();
    expect(moveDestination(dir("src/lib"), "")).toBe("lib");
  });

  it("remaps and prunes expanded folders", () => {
    const expanded = new Set(["src", "src/lib", "docs"]);
    expect([...remapExpanded(expanded, "src", "code")].sort()).toEqual([
      "code",
      "code/lib",
      "docs"
    ]);
    expect([...withoutSubtree(expanded, "src")]).toEqual(["docs"]);
    expect(directoriesToRefresh(cache, expanded)).toEqual(["", "src", "src/lib"]);
  });
});

describe("undoPathOf", () => {
  it("reverts a working-folder operation by its absolute undo path", () => {
    expect(undoPathOf({ path: "docs/a.md", undoPath: "/Users/me/notes/docs/a.md" })).toBe(
      "/Users/me/notes/docs/a.md"
    );
  });

  it("reverts a workspace operation by the resulting path", () => {
    expect(undoPathOf({ path: "src/a.ts" })).toBe("src/a.ts");
    expect(undoPathOf({ path: "src/a.ts", undoPath: undefined })).toBe("src/a.ts");
  });
});
