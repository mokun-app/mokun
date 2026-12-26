import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { validateBranchName, validateOperand } from "../git-workflow-policy.js";
import {
  resetShellSandboxRuntimeConfig,
  setShellSandboxRuntimeConfig
} from "../../sandbox/sandbox-runtime-config.js";
import { authorIdentityEnv, gitCommit } from "./git-commit.js";
import { gitDiff, gitPush, gitStatus } from "./git-tools.js";

/**
 * The test run moves HOME, so the commit path reads the account's own global
 * config through `os.userInfo()`; a test that claims "no identity anywhere"
 * gives the account an empty home, whatever the machine running it has.
 */
function withoutAccountIdentity(): void {
  const account = { ...os.userInfo(), homedir: makeTempDirSync("git-account-home-") };
  const spy = vi.spyOn(os, "userInfo").mockReturnValue(account as ReturnType<typeof os.userInfo>);
  onTestFinished(() => spy.mockRestore());
}

describe("git push operands", () => {
  it("rejects a refspec or option where a branch is expected", () => {
    for (const bad of [
      "+main",
      "-f",
      "--delete",
      "HEAD:main",
      "+refs/heads/main:refs/heads/main"
    ]) {
      expect(validateBranchName(bad), bad).not.toBeNull();
    }
    for (const bad of ["--receive-pack=sh", "-u", "a b"]) {
      expect(validateOperand(bad, "remote"), bad).not.toBeNull();
    }
    for (const good of [
      "origin",
      "https://example.invalid/team/repo.git",
      "HEAD~1",
      "origin/main^"
    ]) {
      expect(validateOperand(good, "remote"), good).toBeNull();
    }
  });

  it("does not let `+main` or an option-shaped remote reach git (force-push guard bypass)", async () => {
    const forced = JSON.parse(await gitPush("/nonexistent", { branch: "+main" }));
    expect(forced).toMatchObject({ success: false });
    expect(forced.error).toMatch(/invalid branch name/);
    const option = JSON.parse(await gitPush("/nonexistent", { remote: "--receive-pack=sh" }));
    expect(option.error).toMatch(/invalid remote/);
  });
});

function repoWithFiles(): { root: string; git: (...args: string[]) => string } {
  const root = makeTempDirSync("git-commit-paths-");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  git("init", "-q");
  git("config", "user.email", "dev@example.invalid");
  git("config", "user.name", "Dev");
  git("config", "commit.gpgsign", "false");
  writeFileSync(path.join(root, "a.txt"), "a\n");
  writeFileSync(path.join(root, "b.txt"), "b\n");
  git("add", ".");
  git("commit", "-q", "-m", "first");
  return { root, git };
}

describe("git commit with paths", () => {
  it("stages exactly the named paths and commits only them, in one call", async () => {
    const { root, git } = repoWithFiles();
    writeFileSync(path.join(root, "a.txt"), "a2\n");
    writeFileSync(path.join(root, "b.txt"), "b2\n");
    writeFileSync(path.join(root, "new file.txt"), "n\n");
    const out = JSON.parse(
      await gitCommit(root, { message: "touch a and new", paths: ["a.txt", "new file.txt"] })
    );
    expect(out, JSON.stringify(out)).toMatchObject({ success: true });
    expect(git("show", "--name-only", "--format=", "HEAD").split("\n").filter(Boolean)).toEqual([
      "a.txt",
      "new file.txt"
    ]);
    expect(git("status", "--porcelain").trim()).toBe("M b.txt");
  });

  it("reads a glob-looking path literally", async () => {
    const { root } = repoWithFiles();
    writeFileSync(path.join(root, "a.txt"), "a2\n");
    const out = JSON.parse(await gitCommit(root, { message: "m", paths: ["*.txt"] }));
    expect(out.success).toBe(false);
  });

  it("without paths commits what is staged, with stageAll everything", async () => {
    const { root, git } = repoWithFiles();
    writeFileSync(path.join(root, "a.txt"), "a2\n");
    writeFileSync(path.join(root, "b.txt"), "b2\n");
    git("add", "a.txt");
    expect(JSON.parse(await gitCommit(root, { message: "staged" })).success).toBe(true);
    expect(git("status", "--porcelain").trim()).toBe("M b.txt");
    expect(JSON.parse(await gitCommit(root, { message: "rest", stageAll: true })).success).toBe(
      true
    );
    expect(git("status", "--porcelain").trim()).toBe("");
  });

  it("stops with an actionable error when git has no identity, before staging anything", async () => {
    withoutAccountIdentity();
    const { root, git } = repoWithFiles();
    // A repository-level empty identity overrides whatever the machine's own config says.
    git("config", "user.name", "");
    git("config", "user.email", "");
    writeFileSync(path.join(root, "a.txt"), "a2\n");
    const out = JSON.parse(await gitCommit(root, { message: "m", paths: ["a.txt"] }));
    expect(out.success).toBe(false);
    expect(out.error).toMatch(/identity/);
    expect(git("diff", "--cached", "--name-only")).toBe("");
  });
});

describe("git failure output", () => {
  it("tells the model why a commit failed, with what git printed on stdout", async () => {
    const root = makeTempDirSync("git-commit-");
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
    git("init", "-q");
    git("config", "user.email", "dev@example.invalid");
    git("config", "user.name", "Dev");
    writeFileSync(path.join(root, "a.txt"), "a\n");
    git("add", ".");
    git("commit", "-q", "-m", "first");
    const out = JSON.parse(await gitCommit(root, { message: "second" }));
    expect(out.success).toBe(false);
    expect(out.error).toMatch(/nothing to commit/);
  });
});

describe("git branch operands", () => {
  it("rejects operands git would read as an option or a pathspec", () => {
    for (const bad of [".", "-f", "--force", "a b", "x..y", "feat:1", "a~1", "ref/", "@", ""]) {
      expect(validateBranchName(bad), bad).not.toBeNull();
    }
    for (const good of ["main", "feature/login", "release-1.2", "fix_bug"]) {
      expect(validateBranchName(good), good).toBeNull();
    }
  });
});

describe("git push target and status names", () => {
  function repoWithRemote() {
    const root = makeTempDirSync("mokun-push-work-");
    const remote = path.join(root, "origin.git");
    execFileSync("git", ["init", "-q", "--bare", remote], { stdio: "pipe" });
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "pipe" });
    git("init", "-q", "-b", "feature");
    git("config", "user.email", "dev@example.invalid");
    git("config", "user.name", "Dev");
    git("config", "push.default", "nothing");
    git("remote", "add", "origin", remote);
    writeFileSync(path.join(root, "a b.txt"), "one\n");
    writeFileSync(path.join(root, "Größe.txt"), "one\n");
    git("add", "a b.txt", "Größe.txt");
    git("commit", "-q", "-m", "first");
    return { root, remote, git };
  }

  it("pushes the current branch explicitly instead of leaving it to push.default", async () => {
    const { root, remote } = repoWithRemote();
    const out = JSON.parse(await gitPush(root, {}));
    expect(out, JSON.stringify(out)).toMatchObject({ success: true, branch: "feature" });
    const heads = execFileSync("git", ["-C", remote, "branch", "--list"], { encoding: "utf8" });
    expect(heads).toContain("feature");
  });

  it("reports changed files by their real names", async () => {
    const { root, git } = repoWithRemote();
    writeFileSync(path.join(root, "a b.txt"), "two\n");
    writeFileSync(path.join(root, "Größe.txt"), "two\n");
    git("add", "Größe.txt");
    writeFileSync(path.join(root, "neu ä.txt"), "x\n");
    const status = JSON.parse(await gitStatus(root));
    expect(status).toMatchObject({ staged: ["Größe.txt"], unstaged: ["a b.txt"] });
    expect(status.untracked).toContain("neu ä.txt");
  });

  it("reports a fresh repository's branch before its first commit", async () => {
    const root = makeTempDirSync("git-status-unborn-");
    execFileSync("git", ["init", "-q", "-b", "trunk"], { cwd: root });
    writeFileSync(path.join(root, "a.txt"), "one\n");
    const status = JSON.parse(await gitStatus(root));
    expect(status).toMatchObject({ success: true, currentBranch: "trunk", untracked: ["a.txt"] });
  });
});

describe("git diff credential files", () => {
  it("leaves a modified dotenv file out and says so", async () => {
    const { root, git } = repoWithFiles();
    writeFileSync(path.join(root, ".env"), "TOKEN=old-value\n");
    git("add", ".env");
    git("commit", "-q", "-m", "env");
    writeFileSync(path.join(root, ".env"), "TOKEN=new-value-9\n");
    writeFileSync(path.join(root, "a.txt"), "a changed\n");
    const out = JSON.parse(await gitDiff(root, {})) as Record<string, unknown>;
    expect(String(out.diff)).toContain("a changed");
    expect(String(out.diff)).not.toContain("new-value-9");
    expect(out.omittedCredentialFiles).toEqual([".env"]);
    const direct = JSON.parse(await gitDiff(root, { file: ".env" })) as Record<string, unknown>;
    expect(String(direct.diff)).not.toContain("new-value-9");
    expect(direct.omittedCredentialFiles).toEqual([".env"]);
  });

  it("keeps a changed credential template in the diff", async () => {
    const { root, git } = repoWithFiles();
    writeFileSync(path.join(root, ".env.example"), "TOKEN=\n");
    git("add", ".env.example");
    git("commit", "-q", "-m", "template");
    writeFileSync(path.join(root, ".env.example"), "TOKEN=\nREGION=\n");
    const out = JSON.parse(await gitDiff(root, {})) as Record<string, unknown>;
    expect(String(out.diff)).toContain("REGION=");
    expect(out.omittedCredentialFiles ?? []).toEqual([]);
  });
});

describe("git commit identity", () => {
  it("turns the identity the user gave into git's own variables, and nothing incomplete", () => {
    expect(
      authorIdentityEnv({ authorName: " Erika Muster ", authorEmail: "erika@example.com" })
    ).toEqual({
      GIT_AUTHOR_NAME: "Erika Muster",
      GIT_AUTHOR_EMAIL: "erika@example.com",
      GIT_COMMITTER_NAME: "Erika Muster",
      GIT_COMMITTER_EMAIL: "erika@example.com"
    });
    expect(authorIdentityEnv({ authorName: "Erika Muster" })).toBeNull();
    expect(authorIdentityEnv({ authorName: "Erika Muster", authorEmail: "erika" })).toBeNull();
    expect(authorIdentityEnv({ authorName: "  ", authorEmail: "erika@example.com" })).toBeNull();
  });

  it("commits with the identity the user gave, writing no git config", async () => {
    const root = makeTempDirSync("git-ident-given-");
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
    git("init", "-q");
    writeFileSync(path.join(root, "a.txt"), "a\n");
    const configBefore = readFileSync(path.join(root, ".git", "config"), "utf8");
    const out = JSON.parse(
      await gitCommit(root, {
        message: "add a",
        stageAll: true,
        authorName: "Erika Muster",
        authorEmail: "erika@example.com"
      })
    );
    expect(out.success).toBe(true);
    expect(readFileSync(path.join(root, ".git", "config"), "utf8")).toBe(configBefore);
  });

  it("turns git's own identity refusal into the structured error", async () => {
    withoutAccountIdentity();
    const root = makeTempDirSync("git-ident-");
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
    git("init", "-q");
    git("config", "user.name", "");
    git("config", "user.email", "");
    writeFileSync(path.join(root, "a.txt"), "a\n");
    const out = JSON.parse(await gitCommit(root, { message: "m", stageAll: true }));
    expect(out.success).toBe(false);
    expect(out.error).toContain("authorName and authorEmail");
    expect(out.error).not.toContain("Please tell me who you are");
  });
});

describe("git diff from a folder inside the repository", () => {
  it("leaves out changed credential files above and inside the folder", async () => {
    // The Linux sandbox gives a command its own /tmp, which hides a repository the test keeps there.
    setShellSandboxRuntimeConfig({ mode: "off" });
    onTestFinished(resetShellSandboxRuntimeConfig);
    const { root, git } = repoWithFiles();
    const sub = path.join(root, "app");
    mkdirSync(sub);
    writeFileSync(path.join(sub, ".env"), "TOKEN=old-value\n");
    writeFileSync(path.join(sub, "main.txt"), "one\n");
    writeFileSync(path.join(root, ".env"), "ROOT_TOKEN=old-value\n");
    git("add", "-f", ".");
    git("commit", "-q", "-m", "second");
    writeFileSync(path.join(sub, ".env"), "TOKEN=fresh-placeholder\n");
    writeFileSync(path.join(root, ".env"), "ROOT_TOKEN=fresh-placeholder\n");
    writeFileSync(path.join(sub, "main.txt"), "two\n");
    writeFileSync(path.join(root, "a.txt"), "changed\n");

    const out = JSON.parse(await gitDiff(sub, {}));

    expect(out.diff).not.toContain("fresh-placeholder");
    expect(out.diff).toContain("+two");
    expect(out.diff).toContain("+changed");
    expect(out.omittedCredentialFiles.sort()).toEqual([".env", "app/.env"]);
  });
});
