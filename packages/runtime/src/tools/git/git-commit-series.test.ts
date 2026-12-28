import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  resetShellSandboxRuntimeConfig,
  setShellSandboxRuntimeConfig
} from "../../sandbox/sandbox-runtime-config.js";
import { gitCommit } from "./git-commit.js";

// The Linux sandbox has a /tmp of its own with only the workspace in it, so git would not find a
// temporary repository from one of its folders. These tests are about the commits.
beforeEach(() => setShellSandboxRuntimeConfig({ mode: "off" }));
afterEach(() => resetShellSandboxRuntimeConfig());

function repo(files: Record<string, string>) {
  const root = makeTempDirSync("git-commit-series-");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  const write = (name: string, text: string) => {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    writeFileSync(path.join(root, name), text);
  };
  git("init", "-q");
  git("config", "user.email", "dev@example.invalid");
  git("config", "user.name", "Dev");
  git("config", "commit.gpgsign", "false");
  for (const [name, text] of Object.entries(files)) write(name, text);
  git("add", ".");
  git("commit", "-q", "-m", "first");
  const filesOf = (rev: string) =>
    git("show", "--no-renames", "--name-only", "--format=", rev).split("\n").filter(Boolean);
  const subjects = () => git("log", "--format=%s").trim().split("\n");
  return { root, git, write, filesOf, subjects };
}

const series = async (root: string, commits: unknown, rest: Record<string, unknown> = {}) =>
  JSON.parse(await gitCommit(root, { commits, ...rest })) as Record<string, unknown> & {
    commits: Array<{ hash: string; message: string }>;
    error: string;
  };

describe("git commit with several commits", () => {
  it("makes them in the given order, each with its own files, and names what is left", async () => {
    const { root, git, write, filesOf, subjects } = repo({ "src/price.ts": "1", "notes.md": "n" });
    write("src/price.ts", "2");
    write("src/cart/total.ts", "new");
    write("src/cart/total.test.ts", "new");
    write("notes.md", "changed");

    const out = await series(root, [
      { message: "price: round once", paths: ["src/price.ts"] },
      { message: "cart: add a total", paths: ["src/cart/"] }
    ]);

    expect(out).toMatchObject({ success: true, leftOver: ["notes.md"] });
    expect(subjects()).toEqual(["cart: add a total", "price: round once", "first"]);
    expect(filesOf("HEAD~1")).toEqual(["src/price.ts"]);
    expect(filesOf("HEAD")).toEqual(["src/cart/total.test.ts", "src/cart/total.ts"]);
    expect(out.commits.at(-1)?.hash).toBe(git("rev-parse", "HEAD").trim());
  });

  it("commits a staged rename under both names and leaves other staged files alone", async () => {
    const { root, git, write, filesOf } = repo({ "old.ts": "a\nb\nc\n", "other.ts": "o" });
    renameSync(path.join(root, "old.ts"), path.join(root, "new.ts"));
    write("other.ts", "changed");
    git("add", "-A");

    const out = await series(root, [{ message: "rename", paths: ["old.ts", "new.ts"] }]);

    expect(out).toMatchObject({ success: true, leftOver: ["other.ts"] });
    expect(filesOf("HEAD")).toEqual(["new.ts", "old.ts"]);
    expect(git("diff", "--cached", "--name-only").trim()).toBe("other.ts");
  });

  it("names files from the workspace folder when it is a part of the repository", async () => {
    const { root, write, filesOf } = repo({ "app/a.ts": "1", "lib/b.ts": "1" });
    write("app/a.ts", "2");
    write("lib/b.ts", "2");
    const out = await series(path.join(root, "app"), [{ message: "app", paths: ["a.ts"] }]);
    expect(out.success, JSON.stringify(out)).toBe(true);
    expect(out.leftOver).toBeUndefined();
    expect(filesOf("HEAD")).toEqual(["app/a.ts"]);
  });

  it("makes no commit when the plan has a mistake, and names each one", async () => {
    const { root, write, subjects } = repo({ "a.ts": "1", "b.ts": "1", "still.ts": "1" });
    write("a.ts", "2");
    write("b.ts", "2");
    const out = await series(root, [
      { message: "one", paths: ["a.ts"] },
      { message: "", paths: ["a.ts", "b.ts"] },
      { message: "three", paths: ["still.ts"] },
      { message: "four" }
    ]);
    expect(out.success).toBe(false);
    expect(out.error).toContain("a.ts is in commit 1 and commit 2");
    expect(out.error).toContain("commit 2 has no message");
    expect(out.error).toContain("commit 3: nothing changed at still.ts");
    expect(out.error).toContain("commit 4 names no paths");
    expect(subjects()).toEqual(["first"]);
  });

  it("refuses a series beside a single commit's arguments", async () => {
    const { root, write, subjects } = repo({ "a.ts": "1" });
    write("a.ts", "2");
    const commits = [{ message: "one", paths: ["a.ts"] }];
    expect((await series(root, commits, { stageAll: true })).success).toBe(false);
    expect((await series(root, commits, { message: "all" })).success).toBe(false);
    expect(subjects()).toEqual(["first"]);
  });

  it("ends at the commit a hook refuses and says which were made", async () => {
    const { root, write, subjects } = repo({ "a.ts": "1", "b.ts": "1", "c.ts": "1" });
    for (const name of ["a.ts", "b.ts", "c.ts"]) write(name, "2");
    const hook = path.join(root, ".git", "hooks", "commit-msg");
    mkdirSync(path.dirname(hook), { recursive: true });
    writeFileSync(hook, '#!/bin/sh\n! grep -q "^two" "$1" || { echo "bad subject"; exit 1; }\n');
    chmodSync(hook, 0o755);

    const out = await series(root, [
      { message: "one", paths: ["a.ts"] },
      { message: "two", paths: ["b.ts"] },
      { message: "three", paths: ["c.ts"] }
    ]);

    expect(out).toMatchObject({ success: false, notCommitted: ["two", "three"] });
    expect(out.commits.map((commit) => commit.message)).toEqual(["one"]);
    expect(out.error).toContain("Commit 2 of 3");
    expect(out.error).toContain("bad subject");
    expect(subjects()).toEqual(["one", "first"]);
  });
});
