import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { discoverSkillsMetadata } from "../skills/lazy-loader.js";
import {
  ensureSkillStateChild,
  getSkillStateDir,
  getSkillStateRoot,
  HARNESS_SKILL_INSTALL_PREFIXES,
  HOME_SKILL_REL_DIRS,
  PROJECT_SKILL_REL_DIRS
} from "./skill-paths.js";
import { DEFAULT_SKILL_SETTINGS } from "../skills/types.js";
import { makeTempDirSync } from "@mokun/core/test-support";

describe("PROJECT_SKILL_REL_DIRS", () => {
  it("is the live discovery list and includes Agent Skills", () => {
    expect(PROJECT_SKILL_REL_DIRS).toContain(".agents/skills");
    expect(DEFAULT_SKILL_SETTINGS.discoveryDirs).toEqual([...PROJECT_SKILL_REL_DIRS]);
  });

  it("lists harness install prefixes used for SKILL.md path rewrite", () => {
    expect(HARNESS_SKILL_INSTALL_PREFIXES).toContain(".agents/skills");
    expect(HARNESS_SKILL_INSTALL_PREFIXES).toContain(".claude/skills");
    expect(HARNESS_SKILL_INSTALL_PREFIXES).toContain(".cursor/skills");
    expect(HARNESS_SKILL_INSTALL_PREFIXES).not.toContain("skills");
  });

  it("never scans the Claude plugins tree as a directory (marketplace catalogs live there)", () => {
    expect(PROJECT_SKILL_REL_DIRS).not.toContain(".claude/plugins" as never);
    expect(HOME_SKILL_REL_DIRS).not.toContain(".claude/plugins" as never);
  });

  it("nests per-skill state under the shared skill-state root", () => {
    const root = getSkillStateRoot();
    expect(getSkillStateDir("impeccable")).toBe(path.join(root, "impeccable"));
  });

  it.each(["..", ".", "...", "", "   ", "../..", "/etc", "a/../../b"])(
    "keeps %j strictly inside the state root",
    (id) => {
      const root = getSkillStateRoot();
      const dir = getSkillStateDir(id);
      const rel = path.relative(root, dir);
      expect(rel).not.toBe("");
      expect(rel.startsWith("..")).toBe(false);
      expect(rel.includes(path.sep)).toBe(false);
    }
  );

  it("maps plugin ids collision-free (`:` → `__`)", () => {
    const root = getSkillStateRoot();
    expect(getSkillStateDir("hookify:writing-rules")).toBe(
      path.join(root, "hookify__writing-rules")
    );
    expect(getSkillStateDir("hookify:writing-rules")).not.toBe(
      getSkillStateDir("hookify-writing-rules")
    );
  });

  it("maps distinct non-canonical ids to distinct state dirs", () => {
    const ids = ["日本", "中文", "ü__ö", "ü:ö", "-", "Deck"];
    const dirs = ids.map((id) => getSkillStateDir(id));
    expect(new Set(dirs).size).toBe(ids.length);
    for (const dir of dirs) expect(path.basename(dir)).toMatch(/^[a-z0-9-]+-[0-9a-f]{8}$/);
  });

  it("gives a project skill its own state dir, never a global skill's with the same id", () => {
    const global = getSkillStateDir("deck", {
      source: "global",
      sourceDir: "/home/u/.config/mokun/skills/deck"
    });
    expect(global).toBe(getSkillStateDir("deck"));
    const repoA = getSkillStateDir("deck", {
      source: "project",
      sourceDir: "/work/a/.agents/skills/deck"
    });
    const repoB = getSkillStateDir("deck", {
      source: "project",
      sourceDir: "/work/b/.agents/skills/deck"
    });
    expect(new Set([global, repoA, repoB]).size).toBe(3);
    for (const dir of [repoA, repoB]) {
      expect(path.dirname(dir)).toBe(getSkillStateRoot());
      expect(path.basename(dir)).toMatch(/^deck~p[0-9a-f]{12}$/);
    }
  });

  it("ensureSkillStateChild accepts only a direct child of the state root", () => {
    const root = getSkillStateRoot();
    expect(ensureSkillStateChild(root)).toBeNull();
    expect(ensureSkillStateChild(path.dirname(root))).toBeNull();
    expect(ensureSkillStateChild(path.join(root, "a", "b"))).toBeNull();
    expect(ensureSkillStateChild(path.join(root, "..", "x"))).toBeNull();
  });

  it("keeps marketplace-qualified plugin ids injective", () => {
    const root = getSkillStateRoot();
    expect(getSkillStateDir("p@m:review")).toBe(path.join(root, "p@m__review"));
    expect(getSkillStateDir("p@m:review")).not.toBe(getSkillStateDir("p-m:review"));
  });

  it("discovers SKILL.md under project .agents/skills", () => {
    const root = makeTempDirSync("mokun-agents-skills-");
    const skillDir = path.join(root, ".agents", "skills", "demo");
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(path.join(skillDir, "SKILL.md"), "# Demo\n");

    const found = discoverSkillsMetadata(root, [...DEFAULT_SKILL_SETTINGS.discoveryDirs]);
    expect(found.some((entry) => entry.sourceDir === skillDir)).toBe(true);
  });
});
