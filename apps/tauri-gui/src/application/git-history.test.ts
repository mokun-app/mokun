import { describe, expect, it } from "vitest";
import { readHistoryPage, readUndo, refreshedHistory, type HistoryPage } from "./git-history.js";

const page = (ids: string[], unpushed = false, more = false): HistoryPage => ({
  repo: true,
  more,
  commits: ids.map((id) => ({ id, shortId: id, title: id, author: "Mira", time: 1, unpushed }))
});

describe("the commit list", () => {
  it("keeps the pages below while the first one is unchanged", () => {
    const shown = page(["c", "b", "a"]);
    expect(refreshedHistory(shown, page(["c", "b"], false, true))).toBe(shown);
  });

  it("starts over after a new commit, a push and a changed branch", () => {
    const shown = page(["b", "a"], true);
    for (const next of [page(["c", "b"], true), page(["b", "a"]), page(["x"]), page([])]) {
      expect(refreshedHistory(shown, next)).toBe(next);
    }
  });

  it("drops what is not a commit, and takes a failure as no answer", () => {
    expect(
      readHistoryPage({ success: true, repo: true, commits: [{}, { id: "a" }] })
    ).toMatchObject({ commits: [{ id: "a", title: "" }], more: false });
    expect(readHistoryPage({ success: false, error: "x" })).toBeNull();
  });

  it("reads why a commit was not undone", () => {
    expect(readUndo({ success: false, reason: "conflict", files: ["a.ts", 1] })).toEqual({
      reason: "conflict",
      files: ["a.ts"]
    });
    expect(readUndo({ success: true, hash: "abc" })).toEqual({ made: "abc" });
  });
});
