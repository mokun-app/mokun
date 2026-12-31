import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createSessionWorktree } from "../tools/session-worktree.js";
import { mergeSessionWorktree, summarizeSessionWorktree } from "./session-worktree-merge.js";

const SESSION_ID = "bbbbbbbb-1111-4222-8333-444444444444";

afterEach(() => vi.unstubAllEnvs());

async function fixture() {
  vi.stubEnv("HOME", makeTempDirSync("session-wt-home-"));
  const repo = makeTempDirSync("session-wt-merge-");
  const run =
    (cwd: string) =>
    (...args: string[]) =>
      execFileSync("git", args, { cwd, encoding: "utf8" });
  const git = run(repo);
  git("init", "-q", "-b", "main");
  git("config", "user.email", "dev@example.invalid");
  git("config", "user.name", "Dev");
  const put = (root: string, file: string, text: string) =>
    writeFileSync(path.join(root, file), text);
  put(repo, "beds.txt", "one\n");
  put(repo, "seeds.txt", "kale\n");
  git("add", ".");
  git("commit", "-q", "-m", "first");
  const bound = await createSessionWorktree(repo, SESSION_ID, "frost-warning");
  if ("error" in bound) throw new Error(bound.error);
  const tree = run(bound.worktreePath);
  const commitInTree = (file: string, text: string) => {
    put(bound.worktreePath, file, text);
    tree("add", ".");
    tree("commit", "-q", "-m", `change ${file}`);
  };
  const read = (file: string) => readFileSync(path.join(repo, file), "utf8");
  return { repo, git, bound, put, commitInTree, read };
}

describe("summarizeSessionWorktree", () => {
  it("names both branches and counts commits, touched files and uncommitted paths", async () => {
    const { bound, commitInTree, put } = await fixture();
    commitInTree("beds.txt", "two\n");
    commitInTree("frost.txt", "minus two\n");
    put(bound.worktreePath, "frost.txt", "minus three\n");
    put(bound.worktreePath, "häufig genutzt.txt", "new\n");

    expect(await summarizeSessionWorktree(bound)).toEqual({
      branch: "frost-warning",
      base: "main",
      commits: 2,
      files: 3,
      uncommitted: ["frost.txt", "häufig genutzt.txt"]
    });
  });

  it("has nothing to say while the project folder is on no branch", async () => {
    const { bound, git } = await fixture();
    git("checkout", "-q", "--detach");
    expect(await summarizeSessionWorktree(bound)).toBeNull();
    expect(await mergeSessionWorktree(bound)).toMatchObject({ ok: false, code: "detached_head" });
  });
});

describe("mergeSessionWorktree", () => {
  it("brings the branch into the project folder and leaves unrelated edits there alone", async () => {
    const { repo, bound, commitInTree, put, read } = await fixture();
    commitInTree("beds.txt", "two\n");
    put(repo, "seeds.txt", "my own edit\n");

    expect(await mergeSessionWorktree(bound)).toMatchObject({
      ok: true,
      branch: "frost-warning",
      base: "main",
      commits: 1,
      files: 1
    });
    expect(read("beds.txt")).toBe("two\n");
    expect(read("seeds.txt")).toBe("my own edit\n");
  });

  it("makes a merge commit when both sides moved on", async () => {
    const { repo, git, bound, commitInTree, put, read } = await fixture();
    commitInTree("beds.txt", "two\n");
    put(repo, "seeds.txt", "leek\n");
    git("commit", "-qam", "seeds");

    expect(await mergeSessionWorktree(bound)).toMatchObject({ ok: true });
    expect(read("beds.txt")).toBe("two\n");
    expect(git("rev-list", "--count", "--merges", "HEAD").trim()).toBe("1");
  });

  it("names the files of a conflict and leaves the project folder as it was", async () => {
    const { repo, git, bound, commitInTree, put, read } = await fixture();
    commitInTree("beds.txt", "two\n");
    put(repo, "beds.txt", "three\n");
    git("commit", "-qam", "beds");
    const head = git("rev-parse", "HEAD");

    expect(await mergeSessionWorktree(bound)).toMatchObject({
      ok: false,
      code: "conflict",
      files: ["beds.txt"]
    });
    expect(git("rev-parse", "HEAD")).toBe(head);
    expect(read("beds.txt")).toBe("three\n");
    expect(git("status", "--porcelain", "--untracked-files=no")).toBe("");
  });

  it("refuses over the project's own uncommitted change to the same file", async () => {
    const { repo, bound, commitInTree, put, read } = await fixture();
    commitInTree("beds.txt", "two\n");
    commitInTree("frost.txt", "minus two\n");
    put(repo, "beds.txt", "my own edit\n");
    put(repo, "frost.txt", "untracked note\n");

    expect(await mergeSessionWorktree(bound)).toMatchObject({
      ok: false,
      code: "project_changes",
      files: ["beds.txt", "frost.txt"]
    });
    expect(read("beds.txt")).toBe("my own edit\n");
    expect(read("frost.txt")).toBe("untracked note\n");
  });

  it("says so when there is nothing to merge", async () => {
    const { bound } = await fixture();
    expect(await mergeSessionWorktree(bound)).toMatchObject({
      ok: false,
      code: "nothing_to_merge"
    });
  });
});
