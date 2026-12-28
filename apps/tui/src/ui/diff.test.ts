import { stripVTControlCharacters } from "node:util";

import { describe, expect, it } from "vitest";

import { diffLines } from "./diff.js";

const plain = (diff: string, width = 40, limit?: number) =>
  diffLines(diff, width, limit).map(stripVTControlCharacters);

describe("diffLines", () => {
  it("names each file once, with what changes in it", () => {
    const quay = "--- a/quay.ts\n+++ b/quay.ts\n@@ -1 +1,2 @@\n-north\n+south\n+east";
    const pier = "--- a/pier.ts\n+++ /dev/null\n@@ -1 +0,0 @@\n-gone";
    expect(plain(`${quay}\n\n${pier}`)).toEqual([
      "quay.ts +2 −1",
      "@@ -1 +1,2 @@",
      "-north",
      "+south",
      "+east",
      "",
      "pier.ts −1",
      "@@ -1 +0,0 @@",
      "-gone"
    ]);
  });

  it("keeps a removed line that looks like a file line", () => {
    const diff = "--- a/notes.sql\n+++ b/notes.sql\n@@ -1,2 +1 @@\n--- old note\n keep";
    expect(plain(diff)).toContain("--- old note");
  });

  it("wraps a long line rather than cutting it", () => {
    const text = "a long line about the north quay ".repeat(3).trim();
    const lines = plain(`+${text}`, 24);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join(" ").replace(/\s+/g, " ")).toBe(`+${text}`);
  });

  it("says how much a limit leaves out", () => {
    expect(plain("+a\n+b\n+c", 40, 2)).toEqual(["+a", "+b", "… 1 more"]);
  });
});
