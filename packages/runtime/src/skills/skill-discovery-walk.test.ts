import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { findSkillRootDirs } from "./skill-discovery-walk.js";
import { makeTempDirSync } from "@mokun/core/test-support";

function tmp(): string {
  return makeTempDirSync("mokun-skill-walk-");
}

function skill(dir: string): string {
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "SKILL.md"), "---\nname: x\ndescription: d\n---\nbody\n");
  return dir;
}

describe("findSkillRootDirs", () => {
  it("finds a skill directory symlinked into the discovery root", () => {
    const root = tmp();
    const real = skill(path.join(tmp(), "my-skill"));
    mkdirSync(path.join(root, "skills"));
    symlinkSync(real, path.join(root, "skills", "my-skill"));

    expect(findSkillRootDirs(root)).toEqual([path.join(root, "skills", "my-skill")]);
  });

  it("terminates on a symlink cycle", () => {
    const root = tmp();
    const a = path.join(root, "a");
    mkdirSync(a);
    symlinkSync(root, path.join(a, "loop"));
    skill(path.join(root, "b"));

    expect(findSkillRootDirs(root)).toEqual([path.join(root, "b")]);
  });

  it("stops at a skill root: nested example SKILL.md files are not skills", () => {
    const root = tmp();
    const pkg = skill(path.join(root, "pkg"));
    skill(path.join(pkg, "examples", "template"));

    expect(findSkillRootDirs(root)).toEqual([pkg]);
  });

  it("bounds the walk depth", () => {
    const root = tmp();
    const shallow = skill(path.join(root, "a", "b"));
    skill(path.join(root, "a", "b2", "c", "d", "e", "deep"));

    expect(findSkillRootDirs(root, 3)).toEqual([shallow]);
  });

  it("skips node_modules and returns nothing for a missing root", () => {
    const root = tmp();
    skill(path.join(root, "node_modules", "pkg"));
    expect(findSkillRootDirs(root)).toEqual([]);
    expect(findSkillRootDirs(path.join(root, "missing"))).toEqual([]);
  });
});
