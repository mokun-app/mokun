import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import { discardSessionWorktree } from "../sessions/session-worktree-discard.js";
import { mokunConfigDir } from "../utils/config-dir.js";
import {
  createSessionWorktree,
  resolveSessionEffectiveWorkspace,
  resolveSessionRepoRoot,
  validateWorktreeBranchName
} from "./session-worktree.js";

const SESSION_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

afterEach(() => vi.unstubAllEnvs());

function projectWithPackage() {
  vi.stubEnv("HOME", makeTempDirSync("session-wt-home-"));
  const repo = makeTempDirSync("session-wt-repo-");
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf8" });
  git(repo, "init", "-q", "-b", "main");
  git(repo, "config", "user.email", "dev@example.invalid");
  git(repo, "config", "user.name", "Dev");
  writeFileSync(path.join(repo, "seeds.test.js"), "// one\n");
  git(repo, "add", ".");
  git(repo, "commit", "-q", "-m", "first");
  const pkg = path.join(repo, "node_modules", "seedlib");
  mkdirSync(pkg, { recursive: true });
  mkdirSync(path.join(repo, "node_modules", ".cache"));
  writeFileSync(path.join(pkg, "package.json"), '{"name":"seedlib"}');
  return { repo, git, pkg };
}

describe("createSessionWorktree", () => {
  it("puts the checkout into Mokun's data folder, with the project's packages in reach", async () => {
    const { repo, git, pkg } = projectWithPackage();
    const bound = await createSessionWorktree(repo, SESSION_ID);
    if ("error" in bound) throw new Error(bound.error);

    expect(path.relative(mokunConfigDir(), bound.worktreePath)).toMatch(
      /^worktrees[\\/]session-wt-repo-.*[\\/]mokun-aaaaaaaa$/
    );
    expect(existsSync(path.join(repo, ".mokun"))).toBe(false);
    const resolve = createRequire(path.join(bound.worktreePath, "seeds.test.js")).resolve;
    expect(resolve("seedlib/package.json")).toBe(realpathSync(path.join(pkg, "package.json")));
    // A tool's cache lands in the worktree, and none of it is a change to commit.
    const modules = path.join(bound.worktreePath, "node_modules");
    expect(lstatSync(modules).isSymbolicLink()).toBe(false);
    expect(existsSync(path.join(modules, ".cache"))).toBe(false);
    expect(git(bound.worktreePath, "status", "--porcelain")).toBe("");
  });

  it("leaves the project's packages alone when the checkout is discarded", async () => {
    const { repo, pkg } = projectWithPackage();
    const bound = await createSessionWorktree(repo, SESSION_ID);
    if ("error" in bound) throw new Error(bound.error);
    const outcome = await discardSessionWorktree({ sessionId: SESSION_ID, ...bound });
    expect(outcome).toMatchObject({ ok: true, worktreeRemoved: true });
    expect(existsSync(bound.worktreePath)).toBe(false);
    expect(existsSync(path.join(pkg, "package.json"))).toBe(true);
  });

  it("still discards a checkout that lies inside the project", async () => {
    const { repo, git } = projectWithPackage();
    const worktreePath = path.join(repo, ".mokun", "worktrees", "mokun-aaaaaaaa");
    const gitBranch = "mokun/session-aaaaaaaa";
    git(repo, "worktree", "add", "-q", "-b", gitBranch, worktreePath);
    const input = { sessionId: SESSION_ID, repoRoot: repo, worktreePath, gitBranch };
    expect(await discardSessionWorktree(input)).toMatchObject({ ok: true, worktreeRemoved: true });
  });
});

describe("session-worktree", () => {
  it("prefers worktree path as effective workspace", () => {
    expect(
      resolveSessionEffectiveWorkspace({
        workspaceRoot: "/repo",
        worktreePath: "/repo/.mokun/worktrees/feat"
      })
    ).toBe("/repo/.mokun/worktrees/feat");
  });

  it("falls back to workspace root", () => {
    expect(resolveSessionEffectiveWorkspace({ workspaceRoot: "/repo" })).toBe("/repo");
  });

  it("resolveSessionRepoRoot prefers repoRoot stamp", () => {
    expect(
      resolveSessionRepoRoot({
        repoRoot: "/repo",
        workspaceRoot: "/repo/.mokun/worktrees/x",
        worktreePath: "/repo/.mokun/worktrees/x"
      })
    ).toBe("/repo");
  });

  it("accepts ordinary branch names", async () => {
    expect(await validateWorktreeBranchName("feature/login-fix")).toBeUndefined();
  });

  it("refuses option-shaped and malformed branch names", async () => {
    expect(await validateWorktreeBranchName("--force")).toMatch(/Invalid branch name/);
    expect(await validateWorktreeBranchName("-b")).toMatch(/Invalid branch name/);
    expect(await validateWorktreeBranchName("bad..name")).toMatch(/Invalid branch name/);
    expect(await validateWorktreeBranchName("")).toMatch(/Invalid branch name/);
  });
});
