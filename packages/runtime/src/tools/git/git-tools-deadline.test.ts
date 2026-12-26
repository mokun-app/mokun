import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Each test loads the modules anew: its own latency model, so what one hook
// taught does not move the next deadline. The wait a hook-running call starts
// at is made small so a cut takes seconds.
beforeEach(() => {
  vi.resetModules();
  vi.doMock("../../platform/learned-exec.js", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../platform/learned-exec.js")>()),
    GIT_LOCAL_CEILING_MS: 2_000
  }));
});
const gitCommit = async (root: string, args: { message: string; stageAll: boolean }) =>
  (await import("./git-commit.js")).gitCommit(root, args);

function repoWithHook(hook: string, script: string): { root: string; head: () => string } {
  const root = makeTempDirSync("git-commit-hook-");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  git("init", "-q");
  git("config", "user.email", "dev@example.invalid");
  git("config", "user.name", "Dev");
  git("config", "commit.gpgsign", "false");
  writeFileSync(path.join(root, "a.txt"), "a\n");
  git("add", ".");
  git("commit", "-q", "-m", "first");
  mkdirSync(path.join(root, ".git", "hooks"), { recursive: true });
  writeFileSync(path.join(root, ".git", "hooks", hook), `#!/bin/sh\n${script}\n`);
  chmodSync(path.join(root, ".git", "hooks", hook), 0o755);
  writeFileSync(path.join(root, "a.txt"), "a2\n");
  return { root, head: () => git("rev-parse", "HEAD").trim() };
}

describe("git commit under a slow user hook", () => {
  it("waits the whole start time, so a one-second hook inside it succeeds", async () => {
    const { root, head } = repoWithHook("pre-commit", "sleep 1");
    const before = head();
    const out = JSON.parse(await gitCommit(root, { message: "slow hook", stageAll: true }));
    expect(out.success).toBe(true);
    expect(out.stopped).toBeUndefined();
    expect(head()).not.toBe(before);
  });

  it("says the harness stopped a hook that outlived the wait, and that nothing was committed", async () => {
    const { root, head } = repoWithHook("pre-commit", "sleep 6");
    const before = head();
    const out = JSON.parse(await gitCommit(root, { message: "never", stageAll: true }));
    expect(out.success).toBe(false);
    expect(out.stopped).toEqual({ by: "harness", afterMs: 2_000, completed: false });
    expect(out.error).toContain("stopped by the harness after 2000 ms");
    expect(head()).toBe(before);
  });

  it("gives a cut hook a longer wait on the retry", async () => {
    const { root, head } = repoWithHook("pre-commit", "sleep 3");
    const before = head();
    const first = JSON.parse(await gitCommit(root, { message: "slow", stageAll: true }));
    expect(first.success).toBe(false);
    // Headroom over the cut (2 x 2000 ms), doubled for the one timeout.
    expect(first.error).toContain("A retry waits up to 8000 ms.");
    const retry = JSON.parse(await gitCommit(root, { message: "slow", stageAll: true }));
    expect(retry.success).toBe(true);
    expect(head()).not.toBe(before);
  }, 20_000);

  it("reports a commit that exists when only a later hook was cut", async () => {
    const { root, head } = repoWithHook("post-commit", "sleep 6");
    const before = head();
    const out = JSON.parse(await gitCommit(root, { message: "made it", stageAll: true }));
    expect(head()).not.toBe(before);
    expect(out).toMatchObject({
      success: true,
      head: head(),
      stopped: { by: "harness", afterMs: 2_000, completed: true }
    });
  });
});
