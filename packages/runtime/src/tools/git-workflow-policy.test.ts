import { symlinkSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import {
  inferCommitMessageStyle,
  parseWorktreeListPorcelain,
  resolveWorktreePath
} from "./git-workflow-policy.js";

describe("resolveWorktreePath", () => {
  const root = "/work/project";

  it("accepts in-repo relative paths", () => {
    expect(resolveWorktreePath(root, "feature-a").ok).toBe(true);
  });

  it("accepts .mokun/worktrees slots", () => {
    expect(resolveWorktreePath(root, ".mokun/worktrees/feature-a").ok).toBe(true);
  });

  it("rejects absolute paths", () => {
    expect(resolveWorktreePath(root, "/tmp/wt").ok).toBe(false);
  });

  it("rejects paths outside the repo tree", () => {
    expect(resolveWorktreePath(root, "../outside").ok).toBe(false);
  });

  it("rejects a path that leaves the repo through a symlinked directory", () => {
    const repo = makeTempDirSync("mokun-worktree-repo-");
    const elsewhere = makeTempDirSync("mokun-worktree-elsewhere-");
    symlinkSync(elsewhere, path.join(repo, "linked"));
    expect(resolveWorktreePath(repo, "linked/feature").ok).toBe(false);
    expect(resolveWorktreePath(repo, "plain/feature").ok).toBe(true);
  });

  it("accepts paths in a repo whose root is spelled with a trailing separator", () => {
    expect(resolveWorktreePath("/", "feature-a").ok).toBe(true);
  });
});

describe("inferCommitMessageStyle", () => {
  it("detects conventional commits", () => {
    const hint = inferCommitMessageStyle([
      { message: "feat(runtime): add git push" },
      { message: "fix(cli): handle gh auth" },
      { message: "chore: bump deps" }
    ]);
    expect(hint).toMatch(/Conventional/i);
  });

  it.each([
    ["Add push support", "Fix the parser", "Update docs"],
    ["Добавить поддержку", "Исправить разбор", "Обновить документы"],
    ["追加: プッシュ対応", "修正: 解析", "更新: 文書"]
  ])("does not judge subjects by capitalization (%s)", (...subjects) => {
    const hint = inferCommitMessageStyle(subjects.map((message) => ({ message })));
    expect(hint).toBe(
      "Mirror tone and length of recent git log subjects before writing commit messages."
    );
  });

  it("detects issue references in any script", () => {
    const hint = inferCommitMessageStyle([
      { message: "修正 #12" },
      { message: "Исправить #13" },
      { message: "Fix #14" }
    ]);
    expect(hint).toMatch(/issue references/);
  });

  it("returns null for empty history", () => {
    expect(inferCommitMessageStyle([])).toBeNull();
  });
});

describe("parseWorktreeListPorcelain", () => {
  it("parses git worktree list --porcelain", () => {
    const raw = `worktree /work/project
HEAD abc123
branch refs/heads/main

worktree /work/project/.mokun/worktrees/feat
HEAD def456
branch refs/heads/feat/x
`;
    const rows = parseWorktreeListPorcelain(raw);
    expect(rows).toHaveLength(2);
    expect(rows[1]?.branch).toContain("feat/x");
  });
});
