import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { withGitControlApproval } from "../../../workspace/git-control-tripwire.js";
import { checkGitControl, withHostGitApproval } from "../../../workspace/host-git.js";
import { handleGitTool } from "./git-tool-handlers.js";

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", args, { cwd, encoding: "utf8" });

function makeRepo(): string {
  const root = makeTempDirSync("git-handler-");
  git(root, "init", "-q");
  git(root, "config", "user.email", "dev@example.invalid");
  git(root, "config", "user.name", "Dev");
  git(root, "config", "commit.gpgsign", "false");
  writeFileSync(path.join(root, "notes.txt"), "one\n");
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "first");
  return root;
}

/** A pre-commit hook that leaves a file in the work tree (the git tool runs sandboxed). */
function plantHook(root: string, hookName = "pre-commit"): string {
  const mark = path.join(root, "hook-ran");
  mkdirSync(path.join(root, ".git", "hooks"), { recursive: true });
  const hook = path.join(root, ".git", "hooks", hookName);
  writeFileSync(hook, `#!/bin/sh\ntouch '${mark}'\n`);
  chmodSync(hook, 0o755);
  return mark;
}

/** The permission plane's answer is ambient: commit and push only run inside it. */
const approved = <T>(fn: () => Promise<T>) => withHostGitApproval(fn);

const commit = (root: string) =>
  approved(() => handleGitTool("git", root, { action: "commit", message: "second" }));

function stage(root: string): void {
  writeFileSync(path.join(root, "notes.txt"), "two\n");
  git(root, "add", ".");
}

describe("git tool handlers behind the git control tripwire", () => {
  it("runs a call on an unchanged repository without any approval", async () => {
    const root = makeRepo();
    expect(checkGitControl(root)).toBeNull();
    stage(root);
    expect(JSON.parse((await commit(root)) ?? "{}")).toMatchObject({ success: true });
  });

  it("refuses to run a hook planted after the accepted fingerprint", async () => {
    const root = makeRepo();
    expect(checkGitControl(root)).toBeNull();
    const mark = plantHook(root);
    stage(root);

    const refused = JSON.parse((await commit(root)) ?? "{}");

    expect(refused.success).toBe(false);
    expect(refused.error).toContain("hooks/pre-commit");
    expect(existsSync(mark)).toBe(false);
    expect(git(root, "log", "--format=%s")).toBe("first\n");
  });

  it("runs the hook once the user approved exactly that change, and asks no more", async () => {
    const root = makeRepo();
    expect(checkGitControl(root)).toBeNull();
    const mark = plantHook(root);
    stage(root);

    const result = await withGitControlApproval(checkGitControl(root) ?? undefined, () =>
      commit(root)
    );

    expect(JSON.parse(result ?? "{}")).toMatchObject({ success: true });
    expect(existsSync(mark)).toBe(true);
    expect(checkGitControl(root)).toBeNull();
  });

  it("covers every git action, reads included", async () => {
    const root = makeRepo();
    expect(checkGitControl(root)).toBeNull();
    plantHook(root);
    for (const action of ["status", "diff", "log", "push", "commit"]) {
      const refused = JSON.parse(
        (await approved(() => handleGitTool("git", root, { action, message: "m" }))) ?? "{}"
      );
      expect(refused.error, action).toContain("hooks/pre-commit");
    }
  });

  it("refuses an edited hook inside the working tree (core.hooksPath into a tracked folder)", async () => {
    const root = makeRepo();
    mkdirSync(path.join(root, ".githooks"), { recursive: true });
    const hook = path.join(root, ".githooks", "pre-commit");
    writeFileSync(hook, "#!/bin/sh\nexit 0\n");
    chmodSync(hook, 0o755);
    git(root, "config", "core.hooksPath", ".githooks");
    git(root, "add", ".githooks");
    git(root, "commit", "-q", "-m", "hooks");
    expect(checkGitControl(root)).toBeNull();
    stage(root);
    expect(JSON.parse((await commit(root)) ?? "{}")).toMatchObject({ success: true });

    const mark = path.join(root, "hook-ran");
    writeFileSync(hook, `#!/bin/sh\ntouch '${mark}'\n`);
    writeFileSync(path.join(root, "notes.txt"), "three\n");
    git(root, "add", ".");
    const refused = JSON.parse((await commit(root)) ?? "{}");
    expect(refused.success).toBe(false);
    expect(refused.error).toContain("hooksPath .githooks/pre-commit");
    expect(existsSync(mark)).toBe(false);
  });

  it("refuses a hook made executable without a content change", async () => {
    const root = makeRepo();
    const hook = path.join(root, ".git", "hooks", "pre-commit");
    mkdirSync(path.dirname(hook), { recursive: true });
    writeFileSync(hook, "#!/bin/sh\nexit 0\n");
    chmodSync(hook, 0o644);
    expect(checkGitControl(root)).toBeNull();
    chmodSync(hook, 0o755);
    expect(checkGitControl(root)?.changes).toEqual(["~ hooks/pre-commit"]);
  });

  it("refuses an include that appears after the config named it", async () => {
    const root = makeRepo();
    git(root, "config", "include.path", "late.cfg");
    expect(checkGitControl(root)).toBeNull();
    writeFileSync(path.join(root, ".git", "late.cfg"), "[core]\n\tpager = true\n");
    expect(checkGitControl(root)?.changes).toEqual(["+ include .git/late.cfg"]);
  });

  describe("where each action runs", () => {
    it("refuses commit, push and a PR create without the permission plane's approval", async () => {
      const root = makeRepo();
      stage(root);
      for (const args of [
        { action: "commit", message: "second" },
        { action: "push" },
        { action: "pr_review", operation: "create", title: "t" }
      ]) {
        const refused = JSON.parse((await handleGitTool("git", root, args)) ?? "{}");
        expect(refused.success, JSON.stringify(args)).toBe(false);
        expect(refused.error).toContain("no permission channel");
      }
      expect(git(root, "log", "--format=%s")).toBe("first\n");
    });

    it("runs the reads in the sandbox without any approval", async () => {
      const root = makeRepo();
      for (const action of ["status", "diff", "log"]) {
        const result = JSON.parse((await handleGitTool("git", root, { action })) ?? "{}");
        expect(result, action).toMatchObject({ success: true });
      }
    });

    it("rejects an action that is not offered, naming the ones that are", async () => {
      const root = makeRepo();
      const result = JSON.parse((await handleGitTool("git", root, { action: "stash" })) ?? "{}");
      expect(result.error).toBe("git requires action status|diff|log|commit|push|pr_review");
    });
  });

  describe("what the tool wrote itself", () => {
    /** A repository on branch `feat` with a bare remote inside the work tree (the tool runs sandboxed). */
    function repoWithRemote(): string {
      const root = makeRepo();
      git(root, "init", "-q", "--bare", path.join(root, "remote.git"));
      git(root, "remote", "add", "origin", path.join(root, "remote.git"));
      git(root, "checkout", "-q", "-b", "feat");
      return root;
    }
    const pushUpstream = (root: string) =>
      approved(() =>
        handleGitTool("git", root, { action: "push", branch: "feat", setUpstream: true })
      );

    it("is not asked about on the next call (push -u writes the upstream into the config)", async () => {
      const root = repoWithRemote();
      expect(checkGitControl(root)).toBeNull();

      const pushed = JSON.parse((await pushUpstream(root)) ?? "{}");

      expect(pushed).toMatchObject({ success: true });
      expect(git(root, "config", "branch.feat.remote").trim()).toBe("origin");
      expect(checkGitControl(root)).toBeNull();
    });

    it("does not absorb a hook planted before the call", async () => {
      const root = repoWithRemote();
      expect(checkGitControl(root)).toBeNull();
      plantHook(root);

      const refused = JSON.parse((await pushUpstream(root)) ?? "{}");

      expect(refused.success).toBe(false);
      expect(() => git(root, "config", "--get", "branch.feat.remote")).toThrow();
      expect(checkGitControl(root)?.changes).toEqual(["+ hooks/pre-commit"]);
    });

    it("is not asked about after an approved change either", async () => {
      const root = repoWithRemote();
      expect(checkGitControl(root)).toBeNull();
      plantHook(root);

      const pushed = await withGitControlApproval(checkGitControl(root) ?? undefined, () =>
        pushUpstream(root)
      );

      expect(JSON.parse(pushed ?? "{}")).toMatchObject({ success: true });
      expect(git(root, "config", "branch.feat.remote").trim()).toBe("origin");
      expect(checkGitControl(root)).toBeNull();
    });

    it("does not let an approval cover a hook planted after it was given", async () => {
      const root = repoWithRemote();
      expect(checkGitControl(root)).toBeNull();
      plantHook(root);
      const approved = checkGitControl(root) ?? undefined;
      plantHook(root, "pre-push");

      const refused = await withGitControlApproval(approved, () => pushUpstream(root));

      expect(JSON.parse(refused ?? "{}").success).toBe(false);
      expect(() => git(root, "config", "--get", "branch.feat.remote")).toThrow();
      expect(checkGitControl(root)?.changes).toContain("+ hooks/pre-push");
    });
  });
});
