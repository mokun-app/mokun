import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { clearSkillCache } from "./lazy-loader.js";
import { SkillBodies } from "./skill-bodies.js";
import { createSkillCatalog } from "./skill-catalog.js";
import { SkillProjectView } from "./skill-project-view.js";
import { DEFAULT_SKILL_SETTINGS } from "./types.js";

const ID = "kiln-notes";
/** A whole-second mtime that can be put back exactly. */
const STAMP = new Date("2030-01-01T00:00:00Z");

function writeBody(file: string, body: string): void {
  writeFileSync(file, `---\nname: ${ID}\ndescription: Notes on firing.\n---\n${body}\n`);
  utimesSync(file, STAMP, STAMP);
}

/** Change the body but not the mtime: a cached render cannot notice. */
function rewriteUnnoticed(file: string, body: string): void {
  writeBody(file, body);
  clearSkillCache();
}

describe("SkillBodies on its own", () => {
  const originalHome = process.env.HOME;
  let file: string;
  let root: string;
  let project: SkillProjectView;
  let bodies: SkillBodies;

  const text = (): string => bodies.render(ID)?.text ?? "";

  beforeEach(() => {
    process.env.HOME = makeTempDirSync("mokun-skill-bodies-home-");
    root = makeTempDirSync("mokun-skill-bodies-");
    const dir = path.join(root, ".mokun", "skills", ID);
    mkdirSync(dir, { recursive: true });
    file = path.join(dir, "SKILL.md");
    writeBody(file, "Fire slowly.");
    clearSkillCache();
    const catalog = createSkillCatalog({ ...DEFAULT_SKILL_SETTINGS }, root);
    project = new SkillProjectView({ catalog }).discover();
    bodies = new SkillBodies({ project });
    expect(text()).toContain("Fire slowly.");
    rewriteUnnoticed(file, "Cool overnight.");
  });

  afterEach(() => {
    process.env.HOME = originalHome;
    clearSkillCache();
  });

  it("reuses a body while the skill file, surface, budget and root are unchanged", () => {
    expect(text()).toContain("Fire slowly.");
  });

  it("renders again after clear", () => {
    bodies.clear();

    expect(text()).toContain("Cool overnight.");
  });

  it("renders again when the file's mtime moves", () => {
    const later = new Date(STAMP.getTime() + 5_000);
    utimesSync(file, later, later);

    expect(text()).toContain("Cool overnight.");
  });

  it("renders again on another surface", () => {
    project.setSurfaceMode("chat");

    expect(text()).toContain("Cool overnight.");
  });

  it("renders again for another project root", () => {
    const skill = project.getById(ID);
    project.lookAt(makeTempDirSync("mokun-skill-bodies-other-"));
    project.addSkills(skill ? [skill] : []);

    expect(text()).toContain("Cool overnight.");
  });

  it("renders again under another budget, which the prompt window sets", () => {
    bodies.setPromptWindow(8_000);

    expect(text()).toContain("Cool overnight.");

    bodies.setPromptWindow(40);
    expect(bodies.render(ID)).toBeNull();
  });

  it("gives nothing for a disabled or switched-off skill", () => {
    project.setDisabledSkills([ID]);
    expect(bodies.render(ID)).toBeNull();

    project.setDisabledSkills([]);
    project.setEnabled(false);
    expect(bodies.render(ID)).toBeNull();
  });

  it("gives an empty block for no active skills", () => {
    expect(bodies.block([])).toBe("");
  });
});
