import { describe, expect, it } from "vitest";

import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { isReadOnlyWithinRoots, segmentsWithinRoots } from "./shell-read-only-roots.js";

describe("isReadOnlyWithinRoots", () => {
  const root = makeTempDirSync("ro-roots-");
  const outside = makeTempDirSync("ro-outside-");
  mkdirSync(path.join(root, "src"));
  symlinkSync(outside, path.join(root, "escape"));
  const within = (command: string) => isReadOnlyWithinRoots(command, [root]);

  it("proves a cd-prefixed chain of read-only commands that stays inside", () => {
    for (const command of [
      `cd ${root} && git status --short; ls | head -5`,
      `cd "${root}" && git log --oneline -5 && git diff --stat 2>/dev/null`,
      `cd ${path.join(root, "src")} && ls`,
      "ls src | head && git status",
      `git -C ${root} log --oneline`
    ]) {
      expect(within(command), command).toBe(true);
    }
  });

  it("still asks when a segment writes, redirects, escapes or substitutes", () => {
    for (const command of [
      `cd ${root} && git status; rm -r build`,
      `cd ${root} && ls > out.txt`,
      `cd ${root} && git commit -m x`,
      `cd ${outside} && ls`,
      `cd ${root}/.. && ls`,
      `cd ${root} && ls /etc`,
      `cd ${root} && cat ../secret`,
      `cd ${root} && ls $(pwd)`,
      `cd ${root} && ls ~`,
      `cd ${root} && wc -l < /etc/passwd`,
      "cd && ls",
      "cd ~ && ls",
      `cd ${root}/escape && ls`,
      `ls ${root}/escape`,
      `cd ${root} && git -C ${outside} log`,
      `cd ${root} && printenv`,
      "grep -f/etc/hosts x .",
      "rg -f/etc/hosts x",
      "cat esc*/s.txt",
      "cat escap[e]/s.txt",
      "ls */",
      "cd esc* && ls",
      "grep -R secret .",
      "grep -rRn secret .",
      "ls -LR .",
      "find . -L -name x",
      "rg --follow secret",
      "tree -l"
    ]) {
      expect(within(command), command).toBe(false);
    }
  });

  it("reads a search pattern, a count and printed text as what they are", () => {
    for (const command of [
      'grep -rn "a.*b" src',
      'grep -n "/api/users" src/a.ts',
      "grep -A 3 '~/x' src/a.ts",
      "ls -R src",
      "tree -L 2 src",
      "find src -name '*.ts'",
      'echo "look in /etc or *"'
    ]) {
      expect(within(command), command).toBe(true);
    }
  });

  it("does not take a file for a search pattern", () => {
    for (const command of [
      "grep -e root /etc/hosts",
      "grep -ie root /etc/hosts",
      "grep --regexp=root /etc/hosts",
      "grep -A 3 root /etc/hosts",
      "grep 3 /etc/hosts",
      "grep -- -x /etc/hosts",
      "grep < /etc/hosts root",
      "grep </etc/hosts root",
      "grep /etc/*",
      "grep -rS root src",
      "head -n 5 /etc/hosts"
    ]) {
      expect(within(command), command).toBe(false);
    }
  });

  it("follows a glob through the folders it can stand for", () => {
    const project = makeTempDirSync("ro-glob-");
    const has = (command: string) => isReadOnlyWithinRoots(command, [project]);
    mkdirSync(path.join(project, "packages", "app"), { recursive: true });
    writeFileSync(path.join(project, "packages", "app", "package.json"), "{}");
    writeFileSync(path.join(project, "notes.md"), "");
    for (const command of [
      "ls *.md",
      "cat packages/*/package.json",
      `cat ${project}/packages/*/package.json`,
      "ls */"
    ]) {
      expect(has(command), command).toBe(true);
    }
    for (const command of [
      "ls /etc/*",
      "ls ../*",
      "cat packages/*/../../../x",
      "cat **/*.json",
      "echo /etc/*"
    ]) {
      expect(has(command), command).toBe(false);
    }
    symlinkSync(outside, path.join(project, "packages", "linked"));
    expect(has("cat packages/*/package.json")).toBe(false);
    writeFileSync(path.join(project, ".env"), "");
    expect(has("cat *.md")).toBe(true);
    expect(has("cat .e*")).toBe(false);
    writeFileSync(path.join(project, "-R"), "");
    expect(has("ls *")).toBe(false);
  });

  it("covers a granted folder besides the workspace", () => {
    expect(isReadOnlyWithinRoots(`cd ${outside} && ls`, [root, outside])).toBe(true);
    expect(isReadOnlyWithinRoots("ls", [])).toBe(false);
  });

  it("judges relative paths from the directory the shell starts in", () => {
    expect(isReadOnlyWithinRoots("ls", [root], path.join(root, "src"))).toBe(true);
    expect(isReadOnlyWithinRoots("ls ..", [root], path.join(root, "src"))).toBe(true);
    expect(isReadOnlyWithinRoots("ls", [root], outside)).toBe(false);
    expect(isReadOnlyWithinRoots("git status", [root], outside)).toBe(false);
    expect(isReadOnlyWithinRoots("ls ../..", [root], path.join(root, "src"))).toBe(false);
    expect(isReadOnlyWithinRoots("cd .. && ls", [root], path.join(root, "src"))).toBe(false);
  });
});

describe("segmentsWithinRoots", () => {
  const root = makeTempDirSync("ro-segments-");
  const outside = makeTempDirSync("ro-segments-outside-");
  const judged = (...segments: string[]) => segmentsWithinRoots(segments, [root]);

  it("judges each command of a line on its own", () => {
    expect(judged("cat a.txt", "cat /etc/hosts")).toEqual([true, false]);
  });

  it("proves nothing that reads the folder after a cd out of the project", () => {
    expect(judged(`cd ${outside}`, "npm test", "ls", "cat a.txt", "grep -r x")).toEqual(
      Array(5).fill(false)
    );
    expect(judged('cd "$DIR"', "ls")).toEqual([false, false]);
  });

  it("still knows what only prints or reads the pipe there", () => {
    expect(judged(`cd ${outside}`, "tail -n 20", "grep -E 'a|b'", 'echo "exit: $?"')).toEqual([
      false,
      true,
      true,
      true
    ]);
  });
});
