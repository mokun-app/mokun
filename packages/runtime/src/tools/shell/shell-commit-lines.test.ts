import { mkdirSync, realpathSync, symlinkSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { commitsInProject } from "./shell-commit-lines.js";

describe("commitsInProject", () => {
  const root = "/work/project";

  it.each([
    "git commit -m 'Add boats'",
    "git add -A && git commit -qm x",
    "cd app && git commit -am x",
    "git -C app -c user.name=Sam commit -m x",
    "GIT_EDITOR=true git commit --amend --no-edit",
    "git init && git add . && git commit -m first",
    "cd .mokun/tmp/a && git init; cd /work/project; git commit -m x"
  ])("sees %j", (command) => {
    expect(commitsInProject(command, root)).toBe(true);
  });

  it.each([
    "git status && git log -1",
    "git log --grep commit",
    "echo git commit",
    "git -C .mokun/tmp/probe commit -m x",
    "cd /tmp/probe && git commit -m x",
    "git init probe && cd probe && git commit --allow-empty -m x",
    "cd probe && git init -q && git commit -m x"
  ])("leaves %j alone", (command) => {
    expect(commitsInProject(command, root)).toBe(false);
  });

  it("reads the folder the shell starts in, links followed", () => {
    const base = realpathSync(makeTempDirSync("commit-lines-"));
    const project = path.join(base, "project");
    mkdirSync(path.join(project, ".mokun"), { recursive: true });
    mkdirSync(path.join(base, "other"));
    symlinkSync(project, path.join(base, "other", "link"));
    const commits = (command: string, start: string) => commitsInProject(command, project, start);
    expect(commits("git commit -m x", path.join(base, "other"))).toBe(false);
    expect(commits("cd link && git commit -m x", path.join(base, "other"))).toBe(true);
  });
});
