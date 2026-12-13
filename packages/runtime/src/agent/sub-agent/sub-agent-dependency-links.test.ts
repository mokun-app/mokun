import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { isLinkedDependency, linkDependencyDirs } from "./sub-agent-dependency-links.js";

function dirs(): { repo: string; wt: string } {
  const base = makeTempDirSync("mokun-dep-links-");
  const repo = path.join(base, "repo");
  const wt = path.join(repo, ".mokun", "worktrees", "w");
  mkdirSync(wt, { recursive: true });
  return { repo, wt };
}

function fakeVenv(repo: string, editable: boolean): string {
  const venv = path.join(repo, ".venv");
  const site = path.join(venv, "lib", "python3.12", "site-packages");
  mkdirSync(site, { recursive: true });
  mkdirSync(path.join(venv, "bin"));
  writeFileSync(path.join(venv, "pyvenv.cfg"), "home = /usr/bin\n");
  writeFileSync(path.join(venv, "bin", "pytest"), `#!${venv}/bin/python\nimport pytest\n`);
  symlinkSync("/usr/bin/true", path.join(venv, "bin", "python"));
  mkdirSync(path.join(site, "other"));
  if (editable) writeFileSync(path.join(site, "pkg.pth"), `${path.join(repo, "src")}\n`);
  return site;
}

describe("linkDependencyDirs", () => {
  it("points an editable install's .pth and console-script shebang at the worktree", () => {
    const { repo, wt } = dirs();
    fakeVenv(repo, true);
    linkDependencyDirs(repo, wt);
    const site = path.join(wt, ".venv", "lib", "python3.12", "site-packages");
    expect(readFileSync(path.join(site, "pkg.pth"), "utf8")).toBe(`${path.join(wt, "src")}\n`);
    expect(readFileSync(path.join(wt, ".venv", "bin", "pytest"), "utf8")).toContain(
      `#!${path.join(wt, ".venv", "bin", "python")}`
    );
    expect(lstatSync(path.join(site, "other")).isSymbolicLink()).toBe(true);
    expect(lstatSync(path.join(wt, ".venv", "bin", "python")).isSymbolicLink()).toBe(true);
    expect(existsSync(path.join(wt, ".venv", "pyvenv.cfg"))).toBe(true);
  });

  it("re-roots the repo path only as a whole path, never a sibling folder", () => {
    const { repo, wt } = dirs();
    const site = fakeVenv(repo, true);
    writeFileSync(path.join(site, "pkg.pth"), `${path.join(repo, "src")}\n${repo}2/lib\n`);
    linkDependencyDirs(repo, wt);
    expect(
      readFileSync(path.join(wt, ".venv", "lib", "python3.12", "site-packages", "pkg.pth"), "utf8")
    ).toBe(`${path.join(wt, "src")}\n${repo}2/lib\n`);
  });

  it("keeps a plain link when the environment does not name the repo", () => {
    const { repo, wt } = dirs();
    fakeVenv(repo, false);
    writeFileSync(path.join(repo, ".venv", "bin", "pytest"), "#!/usr/bin/python\n");
    linkDependencyDirs(repo, wt);
    expect(lstatSync(path.join(wt, ".venv")).isSymbolicLink()).toBe(true);
  });

  it("re-points node_modules workspace links into the worktree", () => {
    const { repo, wt } = dirs();
    mkdirSync(path.join(repo, "packages", "core"), { recursive: true });
    mkdirSync(path.join(repo, "node_modules", "@scope"), { recursive: true });
    mkdirSync(path.join(repo, "node_modules", "left-pad"));
    symlinkSync("../../packages/core", path.join(repo, "node_modules", "@scope", "core"));
    mkdirSync(path.join(wt, "packages", "core"), { recursive: true });
    linkDependencyDirs(repo, wt);
    expect(realpathSync(path.join(wt, "node_modules", "@scope", "core"))).toBe(
      realpathSync(path.join(wt, "packages", "core"))
    );
    expect(realpathSync(path.join(wt, "node_modules", "left-pad"))).toBe(
      realpathSync(path.join(repo, "node_modules", "left-pad"))
    );
  });

  it("links node_modules whole when nothing in it names the repo", () => {
    const { repo, wt } = dirs();
    mkdirSync(path.join(repo, "node_modules", "left-pad"), { recursive: true });
    linkDependencyDirs(repo, wt);
    expect(lstatSync(path.join(wt, "node_modules")).isSymbolicLink()).toBe(true);
  });

  it("treats everything below a dependency folder as linked", () => {
    expect(isLinkedDependency(".venv/bin/pytest")).toBe(true);
    expect(isLinkedDependency("node_modules/")).toBe(true);
    expect(isLinkedDependency("src/node_modules_x.ts")).toBe(false);
  });
});
