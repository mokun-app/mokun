import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { clearSkillCache, discoverSkillsMetadata } from "../skills/lazy-loader.js";
import { skillCatalogEntries } from "../skills/skill-command-hints.js";
import { APP_HELP_SKILL_ID, resolveAppHelpSkillDir } from "./app-help-skill.js";

describe("built-in mokun-help skill", () => {
  const originalHome = process.env.HOME;
  let project: string;

  beforeEach(() => {
    process.env.HOME = makeTempDirSync("mokun-help-home-");
    project = makeTempDirSync("mokun-help-project-");
    clearSkillCache();
  });

  afterEach(() => {
    process.env.HOME = originalHome;
    clearSkillCache();
  });

  it("is found beside its module", () => {
    expect(resolveAppHelpSkillDir()).toMatch(/app-help[\\/]mokun-help$/);
  });

  it("is discovered as a read-only skill the model may load but nobody types", () => {
    const meta = discoverSkillsMetadata(project, []).find((m) => m.id === APP_HELP_SKILL_ID);
    expect(meta).toMatchObject({ source: "builtin", userInvocable: false });
    expect(meta?.modelInvocable).not.toBe(false);
    expect(skillCatalogEntries(meta ? [meta] : []).map((entry) => entry.id)).toEqual([
      APP_HELP_SKILL_ID
    ]);
  });

  it("gives way to a user skill of the same id", () => {
    const own = path.join(project, ".mokun", "skills", APP_HELP_SKILL_ID);
    mkdirSync(own, { recursive: true });
    writeFileSync(
      path.join(own, "SKILL.md"),
      `---\nname: ${APP_HELP_SKILL_ID}\ndescription: A team's own notes on the app.\n---\n\nAsk the help desk.\n`
    );
    const metas = discoverSkillsMetadata(project, [".mokun/skills"]).filter(
      (m) => m.id === APP_HELP_SKILL_ID
    );
    expect(metas.map((m) => m.source)).toEqual(["project"]);
  });
});
