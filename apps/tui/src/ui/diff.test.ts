import { stripVTControlCharacters } from "node:util";

import { describe, expect, it } from "vitest";

import { diffLines, isDiff } from "./diff.js";

const plain = (diff: string, width = 40) =>
  diffLines(diff, width).map((row) => stripVTControlCharacters(row).trimEnd());

describe("diffLines", () => {
  it("names each file once, with what changes in it", () => {
    const quay = "--- a/quay.ts\n+++ b/quay.ts\n@@ -1 +1,2 @@\n-north\n+south\n+east";
    const pier = "--- a/pier.ts\n+++ /dev/null\n@@ -1 +0,0 @@\n-gone";
    expect(plain(`${quay}\n\n${pier}`)).toEqual([
      "quay.ts +2 −1",
      "1 - north",
      "1 + south",
      "2 + east",
      "",
      "pier.ts −1",
      "1 - gone"
    ]);
  });

  it("numbers each line by the file it is in, and marks the gap between two hunks", () => {
    const diff = [
      "--- a/tide.ts",
      "+++ b/tide.ts",
      "@@ -8,3 +8,3 @@ function tide()",
      " low",
      "-high",
      "+flood",
      " slack",
      "@@ -98,2 +98,3 @@",
      " ebb",
      "+neap"
    ].join("\n");
    expect(plain(diff)).toEqual([
      "tide.ts +2 −1",
      "── function tide() ─────────────────────",
      "  8   low",
      "  9 - high",
      "  9 + flood",
      " 10   slack",
      "── ⋯ ───────────────────────────────────",
      " 98   ebb",
      " 99 + neap"
    ]);
  });

  it("keeps a removed line that looks like a file line", () => {
    const diff = "--- a/notes.sql\n+++ b/notes.sql\n@@ -1,2 +1 @@\n--- old note\n keep";
    expect(plain(diff)).toContain("1 - -- old note");
  });

  it("wraps a long line rather than cutting it", () => {
    const text = "a long line about the north quay ".repeat(3).trim();
    const lines = plain(`+${text}`, 24);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join(" ").replace(/\s+/g, " ")).toBe(`+ ${text}`);
  });

  it("tells what git printed as a diff from text with dashes, and drops git's preamble", () => {
    const printed =
      "diff --git a/quay.ts b/quay.ts\nindex 1a2b3c4..5d6e7f8 100644\n--- a/quay.ts\n+++ b/quay.ts\n@@ -1 +1 @@\n-north\n+south";
    expect(isDiff(printed)).toBe(true);
    expect(plain(printed)[0]).toBe("quay.ts +1 −1");
    expect(isDiff("--- results ---\n+++ done")).toBe(false);
  });
});
