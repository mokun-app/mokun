import { describe, expect, it } from "vitest";
import { layoutLength, parseUnifiedDiff, windowRowCounts } from "./tool-diff-rows.js";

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

describe("windowRowCounts", () => {
  it("spends the window over the hunks in order", () => {
    const hunks = parseUnifiedDiff(`${DIFF}\n@@ -40 +41 @@\n-a\n+b`)!;
    expect(windowRowCounts(hunks, 6, true)).toEqual([5, 1]);
    expect(windowRowCounts(hunks, 0, true)).toEqual([0, 0]);
  });
});
