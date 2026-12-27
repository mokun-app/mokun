import { describe, expect, it } from "vitest";
import {
  collectDiffHydrationSources,
  extractHydratedDiffText,
  hydratedDiffsOf,
  filesChangedHeaderTitle,
  matchHydrationPath,
  precedingUserCheckpointRunId,
  precedingUserOrder,
  relativePathForEditor,
  visibleChangedFiles
} from "./diff-apply-plane.js";

describe("diff-apply-plane", () => {
  it("filters reverted paths and titles with undone counts", () => {
    const summary = {
      files: [
        { path: "a.ts", displayName: "a.ts", additions: 1, deletions: 0 },
        { path: "b.ts", displayName: "b.ts", additions: 2, deletions: 1 }
      ],
      totalAdditions: 3,
      totalDeletions: 1
    };
    expect(visibleChangedFiles(summary, new Set(["a.ts"])).map((file) => file.path)).toEqual([
      "b.ts"
    ]);
    expect(filesChangedHeaderTitle(1, 0)).toBe("1 file changed");
    expect(filesChangedHeaderTitle(2, 1)).toBe("2 files changed · 1 undone");
  });

  it("resolves editor-relative paths under the workspace root", () => {
    expect(relativePathForEditor("src/a.ts", "/ws")).toBe("src/a.ts");
    expect(relativePathForEditor("/ws/src/a.ts", "/ws")).toBe("src/a.ts");
    expect(relativePathForEditor("/other/a.ts", "/ws")).toBeNull();
    expect(relativePathForEditor("/abs.ts", null)).toBeNull();
  });

  it("reads the preceding user checkpoint run id", () => {
    const messages = [
      { id: "u1", role: "user", checkpointRunId: "run-1" },
      { id: "a1", role: "assistant" },
      { id: "u2", role: "user" },
      { id: "a2", role: "assistant" }
    ];
    expect(precedingUserCheckpointRunId(messages, "a1")).toBe("run-1");
    expect(precedingUserCheckpointRunId(messages, "a2")).toBeNull();
  });

  it("collects write-tool hydration sources between user and assistant orders", () => {
    const messages = [
      { id: "u1", role: "user", order: 1 },
      {
        id: "t1",
        role: "tool",
        order: 2,
        toolName: "workspace_edit",
        presentation: { countsInDiff: true as const, targetPath: "src/a.ts" }
      },
      {
        id: "t2",
        role: "tool",
        order: 3,
        toolName: "shell_exec",
        presentation: { icon: "shell" }
      },
      { id: "a1", role: "assistant", order: 4 }
    ];
    expect(precedingUserOrder(messages, "a1")).toBe(1);
    expect(collectDiffHydrationSources(messages, 1, 4)).toEqual([
      { messageId: "t1", toolName: "workspace_edit", pathHint: "src/a.ts" }
    ]);
  });

  it("lets countsInDiff decide, not the tool name or icon", () => {
    const row = (id: string, order: number, presentation: { countsInDiff?: true }) => ({
      id,
      order,
      role: "tool",
      toolName: "plant_notes",
      presentation
    });
    const messages = [row("t1", 2, { countsInDiff: true }), row("t2", 3, {})];
    expect(collectDiffHydrationSources(messages, 1, 4).map((source) => source.messageId)).toEqual([
      "t1"
    ]);
  });

  it("extracts hydrated diff text and matches path hints", () => {
    expect(extractHydratedDiffText({ diff: "@@ -1 +1 @@\n+a" })).toContain("@@");
    expect(extractHydratedDiffText({ text: "hello" })).toBeNull();
    expect(matchHydrationPath("src/a.ts", ["src/a.ts", "src/b.ts"])).toBe("src/a.ts");
    expect(matchHydrationPath("a.ts", ["src/a.ts"])).toBe("src/a.ts");
  });

  it("keeps every write of a path as a source, so a failed first attempt hides nothing", () => {
    const write = (id: string, order: number) => ({
      id,
      order,
      role: "tool",
      toolName: "workspace_replace",
      presentation: { countsInDiff: true as const, targetPath: "noten.py" }
    });
    const messages = [{ id: "u1", role: "user", order: 1 }, write("t1", 2), write("t2", 3)];
    expect(collectDiffHydrationSources(messages, 1, 4).map((source) => source.messageId)).toEqual([
      "t1",
      "t2"
    ]);
  });

  it("hands each file of a multi-file write its own section", () => {
    const fileDiffs = [
      { path: "noten.py", diff: "--- noten.py\n+++ noten.py\n@@ -1 +1 @@\n+a" },
      { path: "test_noten.py", diff: "--- test_noten.py\n+++ test_noten.py\n@@ -1 +1 @@\n+b" }
    ];
    const details = { diff: `${fileDiffs[0]!.diff}\n\n${fileDiffs[1]!.diff}`, fileDiffs };
    expect(hydratedDiffsOf(details, "noten.py", ["noten.py", "test_noten.py"])).toEqual(fileDiffs);
    expect(hydratedDiffsOf(details, "noten.py", ["noten.py"])).toEqual([fileDiffs[0]]);
  });

  it("files a one-file diff under its path hint or the lone summary file", () => {
    const details = { diff: "@@ -1 +1 @@\n+a" };
    expect(hydratedDiffsOf(details, "b.ts", ["a.ts", "b.ts"])).toEqual([
      { path: "b.ts", diff: "@@ -1 +1 @@\n+a" }
    ]);
    expect(hydratedDiffsOf(details, undefined, ["a.ts"])[0]?.path).toBe("a.ts");
    expect(hydratedDiffsOf(details, undefined, ["a.ts", "b.ts"])).toEqual([]);
  });
});
