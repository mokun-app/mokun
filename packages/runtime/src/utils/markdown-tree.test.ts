import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { listMarkdownTree } from "./markdown-tree.js";

describe("listMarkdownTree", () => {
  it("lists a folder's own files first and enters subfolders, but no links", () => {
    const dir = makeTempDirSync("mokun-md-");
    const outside = makeTempDirSync("mokun-md-out-");
    mkdirSync(path.join(dir, "a-team", "web"), { recursive: true });
    for (const file of ["z.md", "notes.txt", "a-team/b.md", "a-team/web/c.md"]) {
      writeFileSync(path.join(dir, file), "x");
    }
    writeFileSync(path.join(outside, "d.md"), "x");
    symlinkSync(outside, path.join(dir, "linked"));

    expect(listMarkdownTree(dir)).toEqual([
      "z.md",
      path.join("a-team", "b.md"),
      path.join("a-team", "web", "c.md")
    ]);
  });
});
