import { describe, expect, it } from "vitest";
import { generateDiff } from "../../tools/workspace-write/diff.js";
import { resolveFileChanges, splitDiffByFile } from "./file-changes.js";

const lines = (count: number, tag = "L"): string[] =>
  Array.from({ length: count }, (_, i) => `${tag}${i}`);

function twoFileDiff(): { diff: string; edited: string } {
  const before = lines(60);
  const after = [...before];
  after[5] = "five";
  after[50] = "fifty";
  const edited = generateDiff(before.join("\n"), after.join("\n"), "noten.py");
  const test = generateDiff(
    "def t():\n  pass\n",
    "def t():\n  pass\ndef u():\n  pass\n",
    "test_noten.py"
  );
  return { diff: `${edited}\n\n${test}`, edited };
}

describe("splitDiffByFile", () => {
  it("returns each file's own section, header included", () => {
    const { diff, edited } = twoFileDiff();
    const files = splitDiffByFile(diff);
    expect(files.map((file) => file.path)).toEqual(["noten.py", "test_noten.py"]);
    expect(files[0]?.diff).toBe(edited);
    expect(files[1]?.diff.startsWith("--- test_noten.py\n+++ test_noten.py\n@@")).toBe(true);
  });

  it("reads a deleted `-- x` line inside a hunk as content, not as a file header", () => {
    const diff = generateDiff("a\n-- note\n++ sum\nb\n", "a\nb\n", "q.sql");
    expect(splitDiffByFile(diff).map((file) => file.path)).toEqual(["q.sql"]);
  });

  it("names a created file by its target and joins two sections of one file", () => {
    const created = "--- /dev/null\n+++ new.py\n@@ -0,0 +1,1 @@\n+x";
    const first = generateDiff("a\n", "b\n", "old.py");
    const again = generateDiff("c\n", "d\n", "old.py");
    const files = splitDiffByFile([created, first, again].join("\n\n"));
    expect(files.map((file) => file.path)).toEqual(["new.py", "old.py"]);
    expect(files[1]?.diff.match(/^--- old\.py$/gm)).toHaveLength(2);
  });
});

describe("resolveFileChanges", () => {
  it("takes the result's per-file counts, not a recount of the joined diff", () => {
    const { diff } = twoFileDiff();
    const output = JSON.stringify({
      success: true,
      files: [
        { path: "noten.py", additions: 2, deletions: 2 },
        { path: "test_noten.py", additions: 2, deletions: 0 }
      ]
    });
    expect(resolveFileChanges({ output, uiDiff: diff })).toEqual([
      { path: "noten.py", additions: 2, deletions: 2 },
      { path: "test_noten.py", additions: 2, deletions: 0 }
    ]);
  });

  it("counts a section itself when the result names no counts for it", () => {
    const { diff } = twoFileDiff();
    expect(resolveFileChanges({ output: "ok", uiDiff: diff })).toEqual([
      { path: "noten.py", additions: 2, deletions: 2 },
      { path: "test_noten.py", additions: 2, deletions: 0 }
    ]);
  });

  it("leaves a one-file call to the step's own path", () => {
    const { edited } = twoFileDiff();
    expect(resolveFileChanges({ uiDiff: edited })).toBeUndefined();
    expect(resolveFileChanges({})).toBeUndefined();
  });
});
