import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { findSkillMdDirectories, resolveSkillRootFromRepo } from "./skill-source-fetcher.js";
import { makeTempDirSync } from "@mokun/core/test-support";

describe("resolveSkillRootFromRepo", () => {
  let tempDir: string;

  afterEach(() => {
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  });

  it("finds nested skills/<name>/SKILL.md under a repo root", () => {
    tempDir = makeTempDirSync("mokun-skill-root-");
    const skillDir = path.join(tempDir, "skills", "last30days");
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(path.join(skillDir, "SKILL.md"), "---\nname: last30days\n---\n");

    expect(resolveSkillRootFromRepo(tempDir)).toBe(skillDir);
    expect(findSkillMdDirectories(tempDir)).toEqual([skillDir]);
  });

  it("rejects repos with multiple skill packages", () => {
    tempDir = makeTempDirSync("mokun-skill-multi-");
    for (const name of ["a", "b"]) {
      const skillDir = path.join(tempDir, "skills", name);
      mkdirSync(skillDir, { recursive: true });
      writeFileSync(path.join(skillDir, "SKILL.md"), `---\nname: ${name}\n---\n`);
    }
    expect(() => resolveSkillRootFromRepo(tempDir)).toThrow(/Multiple skills/);
  });

  it("picks the skill a registry names by its folder or its frontmatter name", () => {
    tempDir = makeTempDirSync("mokun-skill-named-");
    const write = (relative: string, name: string): string => {
      const skillDir = path.join(tempDir, relative);
      mkdirSync(skillDir, { recursive: true });
      writeFileSync(path.join(skillDir, "SKILL.md"), `---\nname: ${name}\n---\n`);
      return skillDir;
    };
    const byFolder = write("skills/chart-helper", "Chart helper");
    const byName = write("extras/pkg", "Table Tools");

    expect(resolveSkillRootFromRepo(tempDir, "chart-helper")).toBe(byFolder);
    expect(resolveSkillRootFromRepo(tempDir, "table-tools")).toBe(byName);
    expect(() => resolveSkillRootFromRepo(tempDir, "other")).toThrow(/"other" not found/);
    expect(() => resolveSkillRootFromRepo(tempDir, "日本語")).toThrow(/not found/);
  });

  it("refuses the only skill of a repository when it is not the one the registry named", () => {
    tempDir = makeTempDirSync("mokun-skill-single-");
    const skillDir = path.join(tempDir, "skills", "chart-helper");
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(path.join(skillDir, "SKILL.md"), "---\nname: chart-helper\n---\n");
    expect(() => resolveSkillRootFromRepo(tempDir, "renamed-skill")).toThrow(/not found/);
  });
});
