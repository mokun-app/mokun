import { describe, expect, it } from "vitest";

import { inferCommitMessageStyle, parseWorktreeListPorcelain } from "./git-workflow-policy.js";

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
