import { describe, expect, it } from "vitest";
import {
  carriesLineCounts,
  countContentLines,
  countUnifiedDiffStats,
  resolveWriteDiffStats
} from "./diff-stats.js";

describe("countUnifiedDiffStats", () => {
  it("counts added and removed lines from a unified diff", () => {
    const diff = [
      "--- a/file.ts",
      "+++ b/file.ts",
      "@@ -1,3 +1,4 @@",
      " context",
      "-old",
      "+new",
      "+extra",
      " more"
    ].join("\n");
    expect(countUnifiedDiffStats(diff)).toEqual({ additions: 2, deletions: 1 });
  });

  it("reads explicit additions/deletions when the tool omitted a unified diff", () => {
    const payload = JSON.stringify({
      success: true,
      path: "index.html",
      additions: 5,
      deletions: 5,
      edits_applied: 3
    });
    expect(countUnifiedDiffStats(payload)).toEqual({ additions: 5, deletions: 5 });
  });
});

describe("resolveWriteDiffStats", () => {
  it("returns null for non-write tools without a unified diff", () => {
    expect(resolveWriteDiffStats({ toolName: "web_search", output: "+foo" })).toBeNull();
  });

  it("counts uiDiff for anchored edits (not only replace/create)", () => {
    const uiDiff = [
      "--- a/src/a.ts",
      "+++ b/src/a.ts",
      "@@ -1,2 +1,3 @@",
      " keep",
      "-old",
      "+new",
      "+extra"
    ].join("\n");
    expect(
      resolveWriteDiffStats({
        toolName: "workspace_edit_anchored",
        output: JSON.stringify({ diff: uiDiff })
      })
    ).toEqual({ additions: 2, deletions: 1 });
  });

  it("uses content line count for creates without a diff", () => {
    expect(
      resolveWriteDiffStats({
        toolName: "workspace_create",
        output: "Created file",
        args: { path: "a.css", content: "a\nb\nc\n" }
      })
    ).toEqual({ additions: 3, deletions: 0 });
  });

  it("counts content lines without a trailing newline", () => {
    expect(countContentLines("one\ntwo")).toBe(2);
    expect(countContentLines("")).toBe(0);
  });

  it("ignores bullet-style minus lines without a unified diff", () => {
    expect(
      resolveWriteDiffStats({
        toolName: "workspace_replace",
        output: "Error\n- page closed\n- timeout\n- refused"
      })
    ).toBeNull();
  });
});

describe("structured artifacts carry no line counts", () => {
  it("drops +/− for board, deck and Office steps but keeps them for text files", () => {
    const output = '{"diff":"@@ -1 +1 @@\\n-a\\n+b"}';
    expect(resolveWriteDiffStats({ toolName: "create_whiteboard_artifact", output })).toBeNull();
    expect(resolveWriteDiffStats({ toolName: "create_presentation", output })).toBeNull();
    expect(resolveWriteDiffStats({ toolName: "workspace_edit", output })).toEqual({
      additions: 1,
      deletions: 1
    });
    expect(carriesLineCounts("create_document")).toBe(false);
    expect(carriesLineCounts("workspace_replace")).toBe(true);
  });
});
