import { describe, expect, it } from "vitest";

import { SkillService } from "./service.js";
import type { Skill } from "./types.js";

function pluginSkill(plugin: string, bare: string, extra: Partial<Skill> = {}): Skill {
  const dir = `/plugins/${plugin}/skills/${bare}`;
  return {
    id: `${plugin}:${bare}`,
    legacyIds: [bare],
    name: bare,
    description: `${plugin} ${bare} skill.`,
    content: "body",
    slashCommand: undefined,
    mode: undefined,
    references: undefined,
    sourceDir: dir,
    pluginRoot: `/plugins/${plugin}`,
    source: "global",
    priority: "normal",
    filePath: `${dir}/SKILL.md`,
    assetFiles: [],
    ...extra
  };
}

function service(skills: Skill[]): SkillService {
  return new SkillService({
    enabled: true,
    tokenBudget: 10_000,
    maxSkillsPerTurn: 5,
    discoveryDirs: []
  }).addSkills(skills);
}

describe("SkillService plugin skill keys", () => {
  it("lists two plugins' same-named skills under distinct loadable ids", () => {
    const svc = service([pluginSkill("beta", "review"), pluginSkill("alpha", "review")]);
    expect(svc.listCatalogEntries().map((e) => e.id)).toEqual(["alpha:review", "beta:review"]);
  });

  it("refuses an ambiguous bare name and lists the candidate ids", () => {
    const svc = service([pluginSkill("alpha", "review"), pluginSkill("beta", "review")]);
    const result = svc.loadSkill("review");
    expect(result.success).toBe(false);
    expect(result.message).toContain("alpha:review, beta:review");
    expect(svc.getActiveSkillSnapshots()).toEqual([]);

    expect(svc.loadSkill("beta:review").skillId).toBe("beta:review");
  });

  it("makes the / hint load the skill by its id, never by the shared name", () => {
    const svc = service([pluginSkill("alpha", "review"), pluginSkill("beta", "review")]);
    const hint = svc.listCommandHints().find((h) => h.skillId === "beta:review");
    expect(hint?.instruction).toContain('load "beta:review"');
  });

  it("exposes name and legacy ids of active skills for read_skill_file", () => {
    const svc = service([pluginSkill("alpha", "review")]);
    svc.loadSkill("alpha:review");
    expect(svc.getActiveSkillPaths()).toEqual([
      {
        id: "alpha:review",
        name: "review",
        legacyIds: ["review"],
        sourceDir: "/plugins/alpha/skills/review",
        source: "global",
        pluginRoot: "/plugins/alpha"
      }
    ]);
  });

  it("does not let an other-surface standalone shadow the usable plugin skill", () => {
    const chatOnly = {
      ...pluginSkill("x", "review"),
      id: "review",
      legacyIds: undefined,
      mode: "chat"
    };
    const svc = service([chatOnly, pluginSkill("p", "review")]).setSurfaceMode("code");
    expect(svc.loadSkill("review").skillId).toBe("p:review");
  });
});
