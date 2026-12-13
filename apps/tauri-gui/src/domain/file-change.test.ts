import { describe, expect, it } from "vitest";
import { fileChangeSummary, readFileChangeResult } from "./file-change.js";

describe("file change", () => {
  it("reads the runtime's change", () => {
    expect(
      readFileChangeResult({
        success: true,
        label: "Polish the plan",
        changedAt: 1_700_000_000_000,
        compared: "document",
        diff: "@@ -1 +1 @@\n-old\n+new\n",
        additions: 1,
        deletions: 1
      })
    ).toEqual({
      kind: "change",
      change: {
        label: "Polish the plan",
        changedAt: 1_700_000_000_000,
        created: false,
        comparedAsDocument: true,
        diff: "@@ -1 +1 @@\n-old\n+new\n",
        additions: 1,
        deletions: 1,
        truncated: false
      }
    });
    expect(readFileChangeResult({ success: false, error: "No earlier version — x" })).toEqual({
      kind: "error",
      message: "No earlier version — x"
    });
  });

  it("summarizes counts, run, what was compared and a cut", () => {
    const base = {
      label: "Polish the plan",
      changedAt: null,
      created: false,
      comparedAsDocument: true,
      diff: "",
      additions: 12,
      deletions: 3,
      truncated: true
    };
    expect(fileChangeSummary(base)).toBe(
      "+12 −3 · Polish the plan · compared as text · diff cut short"
    );
    expect(
      fileChangeSummary({ ...base, created: true, comparedAsDocument: false, truncated: false })
    ).toBe("Polish the plan");
    expect(
      fileChangeSummary(
        { ...base, changedAt: 0, comparedAsDocument: false, truncated: false },
        5 * 60_000
      )
    ).toMatch(/^\+12 −3 · Polish the plan · 5 minutes ago$/);
  });
});
