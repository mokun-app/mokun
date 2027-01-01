import { describe, expect, it } from "vitest";
import {
  formatDiffCount,
  gitStripMenuItems,
  readGitStrip,
  resolveGitStripPrimary,
  truncateMiddle,
  unfinishedLabel,
  type GitStripView
} from "./git-strip.js";

function strip(overrides: Partial<GitStripView> = {}): GitStripView {
  return {
    root: "/repo",
    repoName: "mokun",
    branch: "main",
    additions: 12,
    deletions: 3,
    changedFiles: 2,
    hasRemote: true,
    ahead: 1,
    ghAvailable: true,
    pullRequest: null,
    ...overrides
  };
}

function pr(
  state: "open" | "draft" | "merged" | "closed",
  checks: "none" | "pending" | "passing" | "failing"
) {
  return {
    number: 42,
    url: "https://github.com/o/r/pull/42",
    title: "Fix",
    state,
    branch: "fix",
    checks: {
      state: checks,
      total: 2,
      passed: 1,
      failed: checks === "failing" ? 1 : 0,
      pending: 0,
      failing: []
    }
  };
}

describe("readGitStrip", () => {
  it("decodes the runtime snapshot tolerantly", () => {
    const view = readGitStrip({
      root: "/repo",
      repoName: "mokun",
      branch: null,
      additions: 1234,
      deletions: -5,
      changedFiles: "x",
      hasRemote: true,
      ahead: null,
      ghAvailable: false,
      pullRequest: {
        number: 7,
        url: "https://x/7",
        state: "weird",
        checks: { state: "failing", failing: [{ name: "ci", url: "https://x" }, { bad: 1 }] }
      }
    });
    expect(view).toMatchObject({
      branch: null,
      additions: 1234,
      deletions: 0,
      changedFiles: 0,
      ahead: null,
      pullRequest: {
        number: 7,
        state: "open",
        checks: { state: "failing", failing: [{ name: "ci", url: "https://x" }] }
      }
    });
  });

  it("is null for null or malformed values", () => {
    expect(readGitStrip(null)).toBeNull();
    expect(readGitStrip({ repoName: "x" })).toBeNull();
  });
});

describe("resolveGitStripPrimary", () => {
  it("offers Create PR without a PR when a remote and gh exist", () => {
    expect(resolveGitStripPrimary(strip())).toEqual({
      kind: "action",
      action: "create_pr",
      label: "Create PR"
    });
  });

  it("falls back to Commit without a remote or gh", () => {
    expect(resolveGitStripPrimary(strip({ hasRemote: false }))).toMatchObject({ action: "commit" });
    expect(resolveGitStripPrimary(strip({ ghAvailable: false }))).toMatchObject({
      action: "commit"
    });
  });

  it("offers Fix CI for a live PR with failing checks, else View PR", () => {
    expect(resolveGitStripPrimary(strip({ pullRequest: pr("open", "failing") }))).toMatchObject({
      action: "fix_ci",
      label: "Fix CI"
    });
    expect(resolveGitStripPrimary(strip({ pullRequest: pr("draft", "pending") }))).toEqual({
      kind: "open",
      url: "https://github.com/o/r/pull/42",
      label: "View PR"
    });
    expect(resolveGitStripPrimary(strip({ pullRequest: pr("merged", "failing") }))).toMatchObject({
      kind: "open"
    });
  });
});

describe("gitStripMenuItems", () => {
  it("locks PR creation without a remote or gh", () => {
    const items = gitStripMenuItems(strip({ ghAvailable: false }));
    expect(items.map((item) => [item.id, item.disabled])).toEqual([
      ["commit", false],
      ["commit_push", false],
      ["create_pr", true],
      ["create_draft_pr", true]
    ]);
  });

  it("hides create items once a PR exists and adds Fix CI only while failing", () => {
    expect(
      gitStripMenuItems(strip({ pullRequest: pr("open", "failing") })).map((item) => item.id)
    ).toEqual(["commit", "commit_push", "fix_ci", "view_pr"]);
    expect(
      gitStripMenuItems(strip({ pullRequest: pr("open", "passing") })).map((item) => item.id)
    ).toEqual(["commit", "commit_push", "view_pr"]);
  });
});

describe("an operation git has not finished", () => {
  const during = (unfinished: unknown) =>
    readGitStrip({ ...strip({ pullRequest: pr("open", "passing") }), unfinished })!;

  it("names it with its conflicts, and ignores one it does not know", () => {
    const rebase = during({ kind: "rebase", branch: "group-tickets", conflicts: 2 });
    expect(rebase.unfinished).toEqual({ kind: "rebase", branch: "group-tickets", conflicts: 2 });
    expect(unfinishedLabel(rebase.unfinished!)).toBe("Rebase not finished · 2 conflicts");
    expect(unfinishedLabel({ kind: "merge", conflicts: 0 })).toBe("Merge not finished");
    expect(during({ kind: "other", conflicts: 1 })).not.toHaveProperty("unfinished");
  });

  it("commits and pushes nothing in the middle of a rebase, and lets a merge be committed", () => {
    const rebase = during({ kind: "rebase", conflicts: 0 });
    expect(resolveGitStripPrimary(rebase)).toMatchObject({ action: "commit", disabled: true });
    const summary = { branch: "mokun/w", base: "main", commits: 2, files: 3, uncommitted: [] };
    const open = gitStripMenuItems(rebase, { summary, running: false }).filter(
      (item) => !item.disabled
    );
    expect(open.map((item) => item.id)).toEqual(["view_pr"]);
    const merge = during({ kind: "merge", conflicts: 1 });
    expect(gitStripMenuItems(merge)[0]).toMatchObject({ id: "commit", disabled: false });
  });
});

describe("a clean tree and a worktree", () => {
  const summary = { branch: "mokun/w", base: "main", commits: 2, files: 3, uncommitted: [] };
  const clean = strip({ ghAvailable: false, changedFiles: 0, ahead: 0 });

  it("locks Commit without changes, and the push without anything to push", () => {
    expect(resolveGitStripPrimary(clean)).toMatchObject({ action: "commit", disabled: true });
    const locked = (view: typeof clean) =>
      gitStripMenuItems(view)
        .slice(0, 2)
        .map((item) => item.disabled);
    expect(locked(clean)).toEqual([true, true]);
    expect(locked({ ...clean, ahead: 1 })).toEqual([true, false]);
  });

  it("offers the merge in the menu, and as the button once everything is committed", () => {
    const merge = { summary, running: false };
    const local = strip({ ghAvailable: false, changedFiles: 3 });
    expect(gitStripMenuItems(local, merge).at(-1)).toMatchObject({
      id: "merge_worktree",
      disabled: false
    });
    expect(resolveGitStripPrimary(local, merge)).toMatchObject({ action: "commit" });
    expect(resolveGitStripPrimary(clean, merge)).toMatchObject({ kind: "merge" });
    expect(resolveGitStripPrimary(clean, { summary, running: true })).toMatchObject({
      action: "commit",
      disabled: true
    });
    const empty = { summary: { ...summary, commits: 0, files: 0 }, running: false };
    expect(gitStripMenuItems(clean, empty).at(-1)).toMatchObject({ disabled: true });
  });
});

describe("formatting", () => {
  it("groups thousands and keeps both ends of long branches", () => {
    expect(formatDiffCount(1234, "en-US")).toBe("1,234");
    expect(truncateMiddle("main")).toBe("main");
    const long = truncateMiddle("feature/very-long-branch-name-for-login-fix", 20);
    expect(long).toHaveLength(20);
    expect(long.startsWith("feature/")).toBe(true);
    expect(long.endsWith("fix")).toBe(true);
    expect(long).toContain("…");
  });
});
