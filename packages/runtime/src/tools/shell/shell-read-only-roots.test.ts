import { describe, expect, it } from "vitest";

import { mkdirSync, symlinkSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { isReadOnlyWithinRoots } from "./shell-read-only-roots.js";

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
