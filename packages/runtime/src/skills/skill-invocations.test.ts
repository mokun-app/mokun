import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { clearSkillCache } from "./lazy-loader.js";
import { SkillActivations } from "./skill-activations.js";
import { createSkillCatalog } from "./skill-catalog.js";
import { SkillInvocations } from "./skill-invocations.js";
import { SkillProjectView } from "./skill-project-view.js";
import { DEFAULT_SKILL_SETTINGS } from "./types.js";

const ID = "kiln-notes";

describe("SkillInvocations on its own", () => {
  const originalHome = process.env.HOME;
  let activations: SkillActivations;
  let invocations: SkillInvocations;

  beforeEach(() => {
    process.env.HOME = makeTempDirSync("mokun-skill-invocations-home-");
    const root = makeTempDirSync("mokun-skill-invocations-");
    const dir = path.join(root, ".mokun", "skills", ID);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      path.join(dir, "SKILL.md"),
      `---\nname: ${ID}\ndescription: Notes on firing.\n---\nFire slowly.\n`
    );
    clearSkillCache();
    const catalog = createSkillCatalog({ ...DEFAULT_SKILL_SETTINGS }, root);
    activations = new SkillActivations();
    invocations = new SkillInvocations({
      project: new SkillProjectView({ catalog }).discover(),
      activations
    });
  });

  afterEach(() => {
    process.env.HOME = originalHome;
    clearSkillCache();
  });

  it("keeps a skill typed as a slash command active across turns", () => {
    expect(invocations.resolveSlash(`/${ID}`).matched).toBe(true);
    expect(activations.isActive(ID)).toBe(false);

    invocations.resolveSlash(`/${ID}`, { activate: true });
    activations.restore(() => true);

    expect(activations.isActive(ID)).toBe(true);
  });

  it("opens a skill for reading without activating it", () => {
    expect(invocations.open(ID)?.body).toContain("Fire slowly.");
    activations.restore(() => true);

    expect(activations.isOpened(ID)).toBe(true);
    expect(activations.isActive(ID)).toBe(false);
  });
});
