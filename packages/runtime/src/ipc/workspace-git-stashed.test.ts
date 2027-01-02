import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it } from "vitest";

import { loadWorkspaceGitChanges } from "./workspace-git-inspector.js";
import { filesStashedSince, stashCount } from "./workspace-git-stashed.js";

const START = Date.UTC(2031, 0, 10, 12);
let root = "";

function git(atMs: number, ...args: string[]): void {
  const date = `@${atMs / 1000} +0000`;
  const identity = ["-c", "user.name=Sam Example", "-c", "user.email=sam@example.com"];
  execFileSync("git", [...identity, "-c", "commit.gpgsign=false", ...args], {
    cwd: root,
    stdio: "pipe",
    env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }
  });
}

function write(file: string, content: string): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), content);
}

beforeEach(() => {
  root = makeTempDirSync("mokun-stashed-since-");
  git(START, "init", "-q", "-b", "main");
  write("src/plan b.txt", "1");
  write("older.txt", "1");
  git(START, "add", ".");
  git(START, "commit", "-qm", "start");
});

describe("filesStashedSince", () => {
  it("names the asked files an entry of this run holds, untracked ones too", async () => {
    write("older.txt", "2");
    git(START - 60_000, "stash", "push", "-q");
    write("src/plan b.txt", "2");
    write("new.txt", "1");
    git(START + 60_000, "stash", "push", "-q", "--include-untracked");

    const asked = ["older.txt", "src/plan b.txt", "new.txt", "gone.txt"];
    expect(await filesStashedSince(root, asked, START)).toEqual(["src/plan b.txt", "new.txt"]);
    expect(await filesStashedSince(path.join(root, "src"), ["plan b.txt"], START)).toEqual([
      "plan b.txt"
    ]);

    git(START + 90_000, "stash", "pop", "-q");
    expect(await filesStashedSince(root, asked, START)).toEqual([]);
  });

  it("names none outside a repository", async () => {
    const plain = makeTempDirSync("mokun-stashed-plain-");
    expect(await filesStashedSince(plain, ["a.txt"], START)).toEqual([]);
    expect(await stashCount(plain)).toBe(0);
  });
});

describe("the changes listing", () => {
  it("tells of the stash once no changed file is left, and again when that moves", async () => {
    write("older.txt", "2");
    const changed = await loadWorkspaceGitChanges(root);
    expect(changed).toMatchObject({ files: [{ path: "older.txt" }] });
    expect(changed).not.toHaveProperty("stashes");

    git(START, "stash", "push", "-q");
    const clean = await loadWorkspaceGitChanges(root);
    expect(clean).toMatchObject({ files: [], stashes: 1 });

    git(START, "stash", "drop", "-q");
    const dropped = await loadWorkspaceGitChanges(root, "revision" in clean ? clean.revision : "");
    expect(dropped).toMatchObject({ files: [] });
    expect(dropped).not.toHaveProperty("stashes");
  });
});
