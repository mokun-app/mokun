import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { commitGitFiles } from "../../ipc/workspace-git-commit.js";
import { loadGitCommitHunks } from "../../ipc/workspace-git-commit-parts.js";
import {
  resetShellSandboxRuntimeConfig,
  setShellSandboxRuntimeConfig
} from "../../sandbox/sandbox-runtime-config.js";
import { gitCommit } from "./git-commit.js";

beforeEach(() => setShellSandboxRuntimeConfig({ mode: "off" }));
afterEach(() => resetShellSandboxRuntimeConfig());

/** A merge of `side` into `main` that stopped at a conflict in "price list.txt". */
function stoppedMerge() {
  const root = makeTempDirSync("git-unfinished-merge-");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  const write = (name: string, text: string) => writeFileSync(path.join(root, name), text);
  const commit = (message: string) => {
    git("add", ".");
    git("commit", "-q", "-m", message);
  };
  git("init", "-q", "-b", "main");
  git("config", "user.email", "dev@example.invalid");
  git("config", "user.name", "Dev");
  git("config", "commit.gpgsign", "false");
  write("price list.txt", "pear 1\n");
  write("notes.txt", "one\n");
  commit("first");
  git("checkout", "-q", "-b", "side");
  write("price list.txt", "pear 2\n");
  write("labels.txt", "new\n");
  commit("side");
  git("checkout", "-q", "main");
  write("price list.txt", "pear 3\n");
  commit("main");
  expect(() => git("merge", "-q", "side")).toThrow();
  const parents = () => git("log", "-1", "--format=%P").trim().split(" ").length;
  return { root, git, write, parents };
}

const ALL = ["price list.txt", "labels.txt"];

describe("a commit while a merge is not finished", () => {
  it("is refused while a file holds both versions, and leaves the conflict as it was", async () => {
    const { root, git } = stoppedMerge();
    const before = git("status", "--porcelain");
    const result = await commitGitFiles(root, "merge side", ALL);
    expect(result).toMatchObject({
      success: false,
      unfinishedMerge: { conflicts: ["price list.txt"], leftOut: [] }
    });
    expect(git("status", "--porcelain")).toBe(before);

    const all = JSON.parse(await gitCommit(root, { message: "merge side", stageAll: true }));
    expect(all.success).toBe(false);
    expect(git("status", "--porcelain")).toBe(before);
  });

  it("becomes the merge once the conflict is decided, and open work elsewhere stays open", async () => {
    const { root, git, write, parents } = stoppedMerge();
    write("price list.txt", "pear 5\n");
    write("notes.txt", "two\n");
    expect(await commitGitFiles(root, "merge side", ALL)).toMatchObject({ success: true });
    expect(parents()).toBe(2);
    expect(git("show", "HEAD:price list.txt")).toBe("pear 5\n");
    expect(git("status", "--porcelain")).toBe(" M notes.txt\n");
  });

  it("names the files of the merge it would leave out", async () => {
    const { root, git, write } = stoppedMerge();
    write("price list.txt", "pear 5\n");
    const before = git("status", "--porcelain");
    const part = JSON.parse(
      await gitCommit(root, { message: "merge side", paths: ["price list.txt"] })
    );
    expect(part).toMatchObject({
      success: false,
      unfinishedMerge: { conflicts: [], leftOut: ["labels.txt"] }
    });
    expect(git("status", "--porcelain")).toBe(before);
  });

  it("takes no single hunks", async () => {
    const { root, git, write } = stoppedMerge();
    write("price list.txt", "pear 5\n");
    write("notes.txt", "two\n");
    const found = await loadGitCommitHunks(root, "notes.txt");
    const hunks = found.success ? found.hunks.map((hunk) => hunk.id) : [];
    const paths = [...ALL, "notes.txt"];
    const result = await commitGitFiles(root, "m", paths, [{ path: "notes.txt", hunks }]);
    expect(result).toMatchObject({ unfinishedMerge: { leftOut: ["notes.txt"] } });
    expect(git("log", "-1", "--format=%s")).toBe("main\n");
    expect(readFileSync(path.join(root, "notes.txt"), "utf8")).toBe("two\n");
  });
});
