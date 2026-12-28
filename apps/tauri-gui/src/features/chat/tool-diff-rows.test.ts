import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  layoutLength,
  parseUnifiedDiff,
  splitDiffByFile,
  windowRowCounts
} from "./tool-diff-rows.js";

const DIFF = [
  "--- a/src/total.ts",
  "+++ b/src/total.ts",
  "@@ -10,4 +10,5 @@ export function total() {",
  " keep",
  "-old one",
  "-old two",
  "+new one",
  "+new two",
  "+new three",
  " tail"
].join("\n");

describe("parseUnifiedDiff", () => {
  it("returns null without a hunk", () => {
    expect(parseUnifiedDiff("just text\n- bullet")).toBeNull();
  });

  it("numbers both sides and pairs each removal run with the additions after it", () => {
    const [hunk] = parseUnifiedDiff(DIFF)!;
    expect(hunk!.header).toContain("@@ -10,4 +10,5 @@");
    const rows = hunk!.rows.map((row) => [row.before?.text ?? null, row.after?.text ?? null]);
    expect(rows).toEqual([
      ["keep", "keep"],
      ["old one", "new one"],
      ["old two", "new two"],
      [null, "new three"],
      ["tail", "tail"]
    ]);
    expect(hunk!.rows[1]!.before!.number).toBe(11);
    expect(hunk!.rows[3]!.after!.number).toBe(13);
  });

  it("keeps diff order for the unified list and counts rows per layout", () => {
    const hunks = parseUnifiedDiff(DIFF)!;
    expect(hunks[0]!.unified.map((line) => line.text)).toEqual([
      "keep",
      "old one",
      "old two",
      "new one",
      "new two",
      "new three",
      "tail"
    ]);
    expect(layoutLength(hunks[0]!, true)).toBe(5);
    expect(layoutLength(hunks[0]!, false)).toBe(7);
  });

  it("treats +++ and --- inside a hunk as content, not file headers", () => {
    const [hunk] = parseUnifiedDiff("@@ -1 +1 @@\n--- comment\n+++i;")!;
    expect(hunk!.unified.map((line) => line.text)).toEqual(["-- comment", "++i;"]);
  });
});

interface DiffCase {
  name: string;
  diff: string;
  headers: string[];
  column: string[];
  rows: (string | null)[][];
  additions: number;
  deletions: number;
}

const { cases } = JSON.parse(
  readFileSync(
    path.join(
      path.dirname(fileURLToPath(import.meta.url)),
      "../../../../../contracts/unified-diff-cases.json"
    ),
    "utf8"
  )
) as { cases: DiffCase[] };

const MARKERS = { added: "+", removed: "−", context: " " } as const;

describe("parseUnifiedDiff shared cases", () => {
  it.each(cases)("$name", (expected) => {
    const hunks = parseUnifiedDiff(expected.diff)!;
    const lines = hunks.flatMap((hunk) => hunk.unified);
    const rows = hunks.flatMap((hunk) => hunk.rows);
    expect(hunks.map((hunk) => hunk.header)).toEqual(expected.headers);
    expect(lines.map((line) => `${MARKERS[line.kind]}${line.number} ${line.text}`)).toEqual(
      expected.column
    );
    expect(rows.map((row) => [row.before?.text ?? null, row.after?.text ?? null])).toEqual(
      expected.rows
    );
    expect([
      rows.filter((row) => row.after?.kind === "added").length,
      rows.filter((row) => row.before?.kind === "removed").length
    ]).toEqual([expected.additions, expected.deletions]);
  });
});

describe("windowRowCounts", () => {
  it("spends the window over the hunks in order", () => {
    const hunks = parseUnifiedDiff(`${DIFF}\n@@ -40 +41 @@\n-a\n+b`)!;
    expect(windowRowCounts(hunks, 6, true)).toEqual([5, 1]);
    expect(windowRowCounts(hunks, 0, true)).toEqual([0, 0]);
  });
});

describe("splitDiffByFile", () => {
  const first = "--- a.txt\n+++ a.txt\n@@ -1 +1 @@\n-one\n+two";

  it("takes a joined diff apart per file and counts each", () => {
    const files = splitDiffByFile(`${first}\n\n--- b.txt\n+++ b.txt\n@@ -0,0 +1 @@\n+new`);
    expect(files.map((file) => [file.path, file.additions, file.deletions])).toEqual([
      ["a.txt", 1, 1],
      ["b.txt", 1, 0]
    ]);
    expect(files[0]!.diff).toBe(first);
  });

  it("names a removed file by its old path and joins a repeated file", () => {
    expect(splitDiffByFile("--- gone.txt\n+++ /dev/null\n@@ -1 +0,0 @@\n-x")[0]!.path).toBe(
      "gone.txt"
    );
    const [only, ...rest] = splitDiffByFile(`${first}\n\n--- a.txt\n+++ a.txt\n@@ -9 +9 @@\n+z`);
    expect(rest).toEqual([]);
    expect([only!.additions, only!.deletions]).toEqual([2, 1]);
  });

  it("is empty without a file header", () => {
    expect(splitDiffByFile("@@ -1 +1 @@\n-a\n+b")).toEqual([]);
  });
});
