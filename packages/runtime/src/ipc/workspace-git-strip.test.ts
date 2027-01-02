import {
  nextPullRequestPollMs,
  PULL_REQUEST_POLL_IDLE_MS,
  PULL_REQUEST_POLL_PENDING_MS
} from "../tools/git/git-pr-poll.js";
import { execFileSync } from "node:child_process";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it, vi } from "vitest";
import { GitStripMonitor, readGitStripLocal, sumNumstat } from "./workspace-git-strip.js";
import type { PullRequestStatus } from "../tools/git/git-pr-tools.js";

function git(cwd: string, ...args: string[]): void {
  execFileSync("git", args, { cwd, stdio: "ignore" });
}

function pr(
  state: PullRequestStatus["state"],
  checks: PullRequestStatus["checks"]["state"]
): PullRequestStatus {
  return {
    number: 7,
    url: "https://github.com/o/r/pull/7",
    title: "t",
    state,
    branch: "feature",
    checks: { state: checks, total: 1, passed: 0, failed: 0, pending: 0, failing: [] }
  };
}

describe("sumNumstat", () => {
  it("sums text rows and counts binary rows as files only", () => {
    expect(sumNumstat("3\t1\ta.ts\n-\t-\timg.png\n10\t0\tb.ts\n")).toEqual({
      additions: 13,
      deletions: 1,
      files: 3
    });
    expect(sumNumstat("")).toEqual({ additions: 0, deletions: 0, files: 0 });
  });
});

describe("nextPullRequestPollMs", () => {
  it("polls fast only while an open PR's checks run", () => {
    expect(nextPullRequestPollMs(pr("open", "pending"))).toBe(PULL_REQUEST_POLL_PENDING_MS);
    expect(nextPullRequestPollMs(pr("draft", "pending"))).toBe(PULL_REQUEST_POLL_PENDING_MS);
    expect(nextPullRequestPollMs(pr("open", "failing"))).toBe(PULL_REQUEST_POLL_IDLE_MS);
    expect(nextPullRequestPollMs(pr("merged", "pending"))).toBe(PULL_REQUEST_POLL_IDLE_MS);
    expect(nextPullRequestPollMs(null)).toBe(PULL_REQUEST_POLL_IDLE_MS);
  });
});

describe("readGitStripLocal", () => {
  it("counts only regular untracked files, never a FIFO or a symlink", async () => {
    const root = path.join(await makeTempDir("strip-special-"), "repo");
    mkdirSync(root);
    git(root, "init", "-q", "-b", "main");
    writeFileSync(path.join(root, "real.txt"), "a\nb\n");
    writeFileSync(path.join(root, "target.txt"), "1\n2\n3\n");
    symlinkSync("target.txt", path.join(root, "link.txt"));
    execFileSync("mkfifo", [path.join(root, "pipe")]);

    const strip = await readGitStripLocal(root);
    // real.txt (2) + target.txt (3); the link and the FIFO add no lines.
    expect(strip?.additions).toBe(5);
  });

  it("is null outside a git work tree", async () => {
    expect(await readGitStripLocal(await makeTempDir("strip-nogit-"))).toBeNull();
  });

  it("reports repo, branch and uncommitted lines including new files", async () => {
    const root = path.join(await makeTempDir("strip-repo-"), "myrepo");
    mkdirSync(root);
    git(root, "init", "-q", "-b", "main");
    git(root, "config", "user.email", "t@example.com");
    git(root, "config", "user.name", "T");
    writeFileSync(path.join(root, "a.txt"), "one\ntwo\nthree\n");
    git(root, "add", ".");
    git(root, "commit", "-q", "-m", "init");
    writeFileSync(path.join(root, "a.txt"), "one\nTWO\n");
    writeFileSync(path.join(root, "new.txt"), "x\ny");

    const strip = await readGitStripLocal(root);
    expect(strip).toMatchObject({
      repoName: "myrepo",
      branch: "main",
      additions: 1 + 2,
      deletions: 2,
      changedFiles: 2,
      hasRemote: false,
      ahead: null
    });
  });

  it("names the branch before its first commit and nothing once HEAD is detached", async () => {
    const root = path.join(await makeTempDir("strip-unborn-"), "fresh");
    mkdirSync(root);
    git(root, "init", "-q", "-b", "main");
    writeFileSync(path.join(root, "a.txt"), "one\n");
    expect(await readGitStripLocal(root)).toMatchObject({ branch: "main", changedFiles: 1 });

    git(root, "-c", "user.email=t@example.com", "-c", "user.name=T", "add", ".");
    git(root, "-c", "user.email=t@example.com", "-c", "user.name=T", "commit", "-q", "-m", "init");
    git(root, "checkout", "-q", "--detach");
    expect((await readGitStripLocal(root))?.branch).toBeNull();
  });

  it("says which operation git is in the middle of, also in a linked worktree", async () => {
    const root = path.join(await makeTempDir("strip-unfinished-"), "tickets");
    mkdirSync(root);
    const run = (...args: string[]) =>
      git(root, "-c", "user.email=t@example.com", "-c", "user.name=T", ...args);
    const commit = (text: string) => {
      writeFileSync(path.join(root, "fares.txt"), text);
      run("add", ".");
      run("commit", "-q", "-m", text.trim());
    };
    run("init", "-q", "-b", "main");
    commit("adult 10\n");
    run("checkout", "-q", "-b", "groups");
    commit("adult 8\n");
    run("checkout", "-q", "main");
    commit("adult 12\n");
    expect(await readGitStripLocal(root)).not.toHaveProperty("unfinished");

    expect(() => run("merge", "-q", "groups")).toThrow();
    expect(await readGitStripLocal(root)).toMatchObject({
      branch: "main",
      unfinished: { kind: "merge", conflicts: 1 }
    });
    run("merge", "--abort");

    const linked = `${root}-linked`;
    run("worktree", "add", "-q", linked, "groups");
    expect(() =>
      git(linked, "-c", "user.email=t@example.com", "-c", "user.name=T", "rebase", "-q", "main")
    ).toThrow();
    expect(await readGitStripLocal(linked)).toMatchObject({
      branch: null,
      unfinished: { kind: "rebase", branch: "groups", conflicts: 1 }
    });
    git(linked, "add", ".");
    expect((await readGitStripLocal(linked))?.unfinished?.conflicts).toBe(0);
    expect(await readGitStripLocal(root)).not.toHaveProperty("unfinished");
  });

  it("names the repository and counts only its own files from a folder inside it", async () => {
    const top = path.join(await makeTempDir("strip-nested-"), "bigrepo");
    const root = path.join(top, "apps", "small");
    mkdirSync(root, { recursive: true });
    git(top, "init", "-q", "-b", "main");
    writeFileSync(path.join(top, "outside.txt"), "one\n");
    writeFileSync(path.join(root, "inside.txt"), "one\n");
    git(top, "add", ".");
    git(top, "-c", "user.email=t@example.com", "-c", "user.name=T", "commit", "-q", "-m", "init");
    writeFileSync(path.join(top, "outside.txt"), "one\ntwo\nthree\n");
    writeFileSync(path.join(root, "inside.txt"), "one\ntwo\n");

    expect(await readGitStripLocal(root)).toMatchObject({
      repoName: "bigrepo",
      additions: 1,
      changedFiles: 1
    });
  });
});

describe("GitStripMonitor", () => {
  it("never shows the strip of the folder that was shown before", async () => {
    const [harbour, weekly] = [await makeTempDir("strip-a-"), await makeTempDir("strip-b-")];
    git(harbour, "init", "-q", "-b", "electricity");
    git(weekly, "init", "-q", "-b", "weekly");
    let root: string | null = harbour;
    const strip = new GitStripMonitor({ resolveRoot: () => root, onChange: () => {} });
    const settled = (branch: string) =>
      vi.waitFor(() => expect(strip.current()?.branch).toBe(branch), { timeout: 5000 });
    try {
      strip.refresh();
      await settled("electricity");
      root = weekly;
      expect(strip.current()).toBeNull();
      strip.refresh();
      await settled("weekly");
      root = harbour;
      expect(strip.current()?.branch).toBe("electricity");
      root = null;
      expect(strip.current()).toBeNull();
    } finally {
      strip.dispose();
    }
  });
});
