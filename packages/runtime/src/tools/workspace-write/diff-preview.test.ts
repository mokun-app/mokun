import { describe, expect, it } from "vitest";
import {
  attachUiDiff,
  buildWriteDiffPreview,
  countLineChanges,
  extractUiDiff
} from "./diff-preview.js";
import { diffHunks, generateDiff } from "./diff.js";

describe("buildWriteDiffPreview", () => {
  it("produces a unified diff for an insert", () => {
    const preview = buildWriteDiffPreview("a\nb\n", "a\nx\nb\n", "f.ts");
    expect(preview.diff).toContain("+++ f.ts");
    expect(preview.diff).toContain("+x");
    expect(preview.additions).toBeGreaterThan(0);
  });

  it("produces a delete hunk", () => {
    const preview = buildWriteDiffPreview("a\nb\nc\n", "a\nc\n", "f.ts");
    expect(preview.diff).toContain("-b");
    expect(preview.deletions).toBeGreaterThan(0);
  });

  it("marks exactly the lines its stats count, for a new file, an insert and a delete", () => {
    const marked = (diff: string, sign: string): number =>
      diff.split("\n").filter((line) => line.startsWith(sign) && !line.startsWith(sign.repeat(3)))
        .length;
    const cases: Array<[string | null, string, number, number]> = [
      [null, "a\nb\nc\n", 3, 0],
      ["a\nb\n", "a\nx\nb\n", 1, 0],
      ["a\nb\nc\n", "a\nc\n", 0, 1],
      ["a\n", "", 0, 1]
    ];
    for (const [before, after, additions, deletions] of cases) {
      const preview = buildWriteDiffPreview(before, after, "f.ts");
      expect([preview.additions, preview.deletions]).toEqual([additions, deletions]);
      expect([marked(preview.diff, "+"), marked(preview.diff, "-")]).toEqual([
        additions,
        deletions
      ]);
    }
  });

  it("caps long diffs", () => {
    const before = Array.from({ length: 10 }, (_, i) => `L${i}`).join("\n");
    const after = Array.from({ length: 400 }, (_, i) => `N${i}`).join("\n");
    const preview = buildWriteDiffPreview(before, after, "big.ts", 50);
    expect(preview.truncated).toBe(true);
    expect(preview.diff.split("\n").length).toBeLessThanOrEqual(52);
    expect(preview.diff).toContain("truncated");
    const lines = preview.diff.split("\n");
    const whole = buildWriteDiffPreview(before, after, "big.ts", 100_000).diff.split("\n");
    expect(lines.slice(-2)).toEqual([
      "…[diff truncated at 50 lines]",
      `…[${whole.length - 50} more lines not shown]`
    ]);
  });

  it("marks binary content", () => {
    const preview = buildWriteDiffPreview("hello\0world", "hello\0world!", "bin.dat");
    expect(preview.diff).toMatch(/binary/i);
  });

  it("synthesizes a create diff when before is null", () => {
    const preview = buildWriteDiffPreview(null, "hello\n", "new.ts");
    expect(preview.diff).toContain("+hello");
    expect(preview.additions).toBeGreaterThan(0);
  });
});

describe("attach/extractUiDiff", () => {
  it("round-trips without leaking into clean output", () => {
    const attached = attachUiDiff("ok", "--- a\n+++ b\n+line");
    const { clean, uiDiff } = extractUiDiff(attached);
    expect(clean).toBe("ok");
    expect(uiDiff).toContain("+line");
  });
});

describe("countLineChanges", () => {
  const rows = (count: number, label: string) =>
    Array.from({ length: count }, (_, i) => `<p>${label} ${i}</p>`).join("\n");

  it("counts two distant edits as the lines that differ", () => {
    const before = rows(300, "row");
    const after = before
      .replace("<p>row 1</p>", "<p>first</p>")
      .replace("<p>row 298</p>", "<p>last</p>");
    expect(countLineChanges(before, after)).toEqual({ additions: 2, deletions: 2 });
  });

  it("counts a pure insertion and a pure deletion without diffing", () => {
    expect(countLineChanges("a\nc", "a\nb\nc")).toEqual({ additions: 1, deletions: 0 });
    expect(countLineChanges("a\nb\nc", "a\nc")).toEqual({ additions: 0, deletions: 1 });
    expect(countLineChanges("same", "same")).toEqual({ additions: 0, deletions: 0 });
  });

  it("removes nothing from a new file and takes a final newline for no line of its own", () => {
    expect(countLineChanges("", "one")).toEqual({ additions: 1, deletions: 0 });
    expect(countLineChanges("", "a\nb\n")).toEqual({ additions: 2, deletions: 0 });
    expect(countLineChanges("a\nb\n", "a\nb\nc")).toEqual({ additions: 1, deletions: 0 });
    expect(countLineChanges("a\nb\n", "a\nb")).toEqual({ additions: 0, deletions: 0 });
    expect(buildWriteDiffPreview(null, "one", "new.txt").diff).not.toMatch(/^-(?!--)/m);
  });

  // Unbounded, a 20,000-line rewrite takes half a minute of synchronous work.
  it("counts a full rewrite of a large file as replaced, within the cell budget", () => {
    expect(countLineChanges(rows(20_000, "old"), rows(20_000, "new"))).toEqual({
      additions: 20_000,
      deletions: 20_000
    });
  }, 5_000);
});

describe("diffHunks", () => {
  it("gives each distant edit its own hunk, in old and new coordinates", () => {
    const old = ["a", "b", "c", "d", "e", "f"];
    const next = ["a", "B", "c", "d", "e", "f", "g"];
    expect(diffHunks(old, next)).toEqual([
      { oldStart: 1, oldEnd: 2, newStart: 1, newEnd: 2 },
      { oldStart: 6, oldEnd: 6, newStart: 6, newEnd: 7 }
    ]);
  });

  it("has no hunk for equal sequences and one for a pure deletion", () => {
    expect(diffHunks(["a", "b"], ["a", "b"])).toEqual([]);
    expect(diffHunks(["a", "b", "c"], ["a", "c"])).toEqual([
      { oldStart: 1, oldEnd: 2, newStart: 1, newEnd: 1 }
    ]);
  });

  it("returns a stretch too large for the budget as one replaced hunk", () => {
    const old = Array.from({ length: 5_000 }, (_, i) => `old ${i}`);
    const next = Array.from({ length: 5_000 }, (_, i) => `new ${i}`);
    expect(diffHunks(old, next)).toEqual([
      { oldStart: 0, oldEnd: 5_000, newStart: 0, newEnd: 5_000 }
    ]);
  }, 5_000);
});

describe("generateDiff", () => {
  const numbered = (count: number): string[] => Array.from({ length: count }, (_, i) => `L${i}`);

  it("emits one hunk per distant edit and no line between them", () => {
    const before = numbered(60);
    const after = [...before];
    after[5] = "five";
    after[50] = "fifty";
    const diff = generateDiff(before.join("\n"), after.join("\n"), "f.py");
    expect(diff.split("\n").filter((line) => line.startsWith("@@"))).toEqual([
      "@@ -3,7 +3,7 @@",
      "@@ -48,7 +48,7 @@"
    ]);
    expect(diff).not.toContain(" L20");
    expect(diff.split("\n").filter((line) => /^[+-]L|^[+-]five|^[+-]fifty/.test(line))).toEqual([
      "-L5",
      "+five",
      "-L50",
      "+fifty"
    ]);
  });

  it("keeps edits closer than their context in one hunk", () => {
    const before = numbered(30);
    const after = [...before];
    after[10] = "a";
    after[15] = "b";
    const diff = generateDiff(before.join("\n"), after.join("\n"), "f.py");
    expect(diff.match(/^@@/gm)).toHaveLength(1);
    expect(diff).toContain(" L12");
  });

  it("counts the same as the stats the preview reports", () => {
    const before = numbered(80);
    const after = [...before];
    after.splice(5, 1, "x", "y");
    after.splice(70, 2);
    const preview = buildWriteDiffPreview(before.join("\n"), after.join("\n"), "f.py");
    expect([preview.additions, preview.deletions]).toEqual([2, 3]);
    expect(preview.diff.match(/^@@/gm)).toHaveLength(2);
  });
});
