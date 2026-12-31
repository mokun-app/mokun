import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it } from "vitest";

import { createSessionWorktree } from "../session-worktree.js";
import { pullRequestWorktreeBranch } from "../session-worktree-homes.js";
import {
  currentBranchSync,
  fetchPullRequestHead,
  pushTargetOf,
  remoteOfRepository
} from "./git-pr-branch.js";

const IDENTITY = ["-c", "user.name=Ada Example", "-c", "user.email=ada@example.com"];

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", [...IDENTITY, ...args], { cwd, encoding: "utf8" }).trim();
}

function commit(cwd: string, file: string, text: string): string {
  writeFileSync(path.join(cwd, file), text);
  git(cwd, "add", file);
  git(cwd, "commit", "-q", "-m", `change ${file}`);
  return git(cwd, "rev-parse", "HEAD");
}

const pullRequest = (headSha: string, fork = false) => ({
  number: 7,
  url: "https://github.com/acme/lantern/pull/7",
  branch: "fix-wick",
  headSha,
  fork
});

/** A clone whose `origin` ends in `acme/lantern`, and a head commit only the remote has. */
async function cloned(ref: string): Promise<{ clone: string; remote: string; headSha: string }> {
  const base = await makeTempDir("mokun-pr-branch-");
  const remote = path.join(base, "acme", "lantern.git");
  mkdirSync(remote, { recursive: true });
  git(remote, "init", "-q", "--bare", "-b", "main");
  const author = path.join(base, "author");
  git(base, "clone", "-q", remote, author);
  git(author, "checkout", "-q", "-B", "main");
  commit(author, "lamp.txt", "lamp\n");
  git(author, "push", "-q", "origin", "main");
  const clone = path.join(base, "clone");
  git(base, "clone", "-q", remote, clone);
  const headSha = commit(author, "wick.txt", "wick\n");
  git(author, "push", "-q", "origin", `HEAD:${ref}`);
  return { clone, remote, headSha };
}

describe("remoteOfRepository", () => {
  it("finds the remote by owner and name in either address form", () => {
    const listing = [
      "origin\tgit@github.com:me/lantern.git (fetch)",
      "upstream\thttps://github.com/Acme/Lantern (fetch)"
    ].join("\n");
    expect(remoteOfRepository(listing, "acme/lantern")).toBe("upstream");
    expect(remoteOfRepository(listing, "me/lantern")).toBe("origin");
    expect(remoteOfRepository(listing, "acme/lan")).toBeUndefined();
  });
});

describe("a worktree with a pull request's state", () => {
  let setup: Awaited<ReturnType<typeof cloned>>;
  const checkOut = async (fork: boolean) => {
    const start = await fetchPullRequestHead(setup.clone, pullRequest(setup.headSha, fork));
    const branch = pullRequestWorktreeBranch("abcdef12-0000", 7);
    const made = await createSessionWorktree(setup.clone, "abcdef12-0000", branch, start);
    if ("error" in made) throw new Error(made.error);
    return made;
  };

  describe("from a branch of the same repository", () => {
    beforeEach(async () => {
      setup = await cloned("refs/heads/fix-wick");
    });

    it("stands on the head commit and pushes to the pull request's branch", async () => {
      const { worktreePath, gitBranch } = await checkOut(false);
      expect(git(worktreePath, "rev-parse", "HEAD")).toBe(setup.headSha);
      expect(currentBranchSync(worktreePath)).toBe(gitBranch);
      const target = { local: gitBranch, remote: "origin", branch: "fix-wick" };
      const push = (branch: string) =>
        pushTargetOf(worktreePath, { branch, remote: "" }, gitBranch);
      expect(push("")).toEqual(target);
      expect(push(gitBranch)).toEqual(target);
      expect(push("fix-wick")).toEqual(target);
      expect(push("other")).toEqual({ local: "other", remote: "origin", branch: "other" });
    });
  });

  it("has no branch to push to when it comes from a fork", async () => {
    setup = await cloned("refs/pull/7/head");
    const { worktreePath, gitBranch } = await checkOut(true);
    expect(git(worktreePath, "rev-parse", "HEAD")).toBe(setup.headSha);
    expect(pushTargetOf(worktreePath, { branch: "", remote: "" }, gitBranch).branch).toBe(
      undefined
    );
  });

  it("refuses a project without a remote for that repository", async () => {
    setup = await cloned("refs/heads/fix-wick");
    git(setup.clone, "remote", "set-url", "origin", "https://github.com/other/thing.git");
    await expect(fetchPullRequestHead(setup.clone, pullRequest(setup.headSha))).rejects.toThrow(
      "acme/lantern"
    );
  });

  it("leaves a branch that only tracks another one alone", async () => {
    setup = await cloned("refs/heads/fix-wick");
    git(setup.clone, "checkout", "-q", "-b", "idea", "--track", "origin/main");
    expect(pushTargetOf(setup.clone, { branch: "", remote: "" }, "idea")).toEqual({
      local: "idea",
      remote: "origin",
      branch: "idea"
    });
  });
});
