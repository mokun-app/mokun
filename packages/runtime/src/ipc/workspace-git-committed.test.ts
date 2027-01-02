import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it } from "vitest";

import { commitsSince, filesCommittedSince } from "./workspace-git-committed.js";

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

function commit(atMs: number, file: string, content: string): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), content);
  git(atMs, "add", "--", file);
  git(atMs, "commit", "-qm", `change ${file}`);
}

beforeEach(() => {
  root = makeTempDirSync("mokun-committed-since-");
  git(START, "init", "-q", "-b", "main");
  commit(START - 60_000, "before.txt", "1");
});

describe("filesCommittedSince", () => {
  it("names the asked files a commit changed since the moment, and no others", async () => {
    commit(START + 60_000, "src/plan b.txt", "1");
    commit(START + 90_000, "other.txt", "1");
    const asked = ["before.txt", "src/plan b.txt", "open.txt"];
    expect(await filesCommittedSince(root, asked, START)).toEqual(["src/plan b.txt"]);
    expect(
      await filesCommittedSince(path.join(root, "src"), ["plan b.txt", "other.txt"], START)
    ).toEqual(["plan b.txt"]);
  });

  it("counts a merge made since with what it brought in", async () => {
    git(START, "switch", "-qc", "side");
    commit(START - 30_000, "merged.txt", "1");
    git(START, "switch", "-q", "main");
    commit(START - 20_000, "main.txt", "1");
    git(START + 60_000, "merge", "-q", "--no-ff", "-m", "merge side", "side");
    expect(await filesCommittedSince(root, ["merged.txt", "main.txt"], START)).toEqual([
      "merged.txt"
    ]);
  });

  it("is empty outside a repository", async () => {
    const plain = makeTempDirSync("mokun-no-repo-");
    expect(await filesCommittedSince(plain, ["a.txt"], START)).toEqual([]);
  });
});

describe("commitsSince", () => {
  it("lists the commits made since the moment, newest first", async () => {
    commit(START + 60_000, "a.txt", "1");
    commit(START + 90_000, "b.txt", "1");
    const commits = await commitsSince(root, START);
    expect(commits.map(({ subject }) => subject)).toEqual(["change b.txt", "change a.txt"]);
    expect(commits[0]!.hash).toMatch(/^[0-9a-f]{7,}$/);
  });
});
