import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { createSkillCatalog } from "./skill-catalog.js";
import { SkillProjectView } from "./skill-project-view.js";
import { DEFAULT_SKILL_SETTINGS, type Skill } from "./types.js";

const kilnSkill: Skill = {
  id: "kiln-notes",
  name: "kiln-notes",
  description: "Notes on firing",
  content: "Body.",
  slashCommand: undefined,
  mode: undefined,
  references: undefined,
  sourceDir: "/skills/kiln-notes",
  source: "global",
  priority: "normal",
  filePath: "/skills/kiln-notes/SKILL.md",
  assetFiles: []
};

describe("SkillProjectView on its own", () => {
  it("keeps a switch to the root it looks at", () => {
    const catalog = createSkillCatalog(
      { ...DEFAULT_SKILL_SETTINGS },
      makeTempDirSync("mokun-view-base-")
    );
    const processView = new SkillProjectView({ catalog });
    const projectView = new SkillProjectView({ catalog });
    projectView.lookAt(makeTempDirSync("mokun-view-"));

    projectView.addSkills([kilnSkill]);
    projectView.setDisabledSkills(["kiln-notes"]);

    expect(projectView.listMeta().map((m) => m.id)).toEqual(["kiln-notes"]);
    expect(projectView.visibleMeta()).toEqual([]);
    expect(processView.listMeta()).toEqual([]);
    expect(processView.settings.projectDisabledSkills ?? []).toEqual([]);
    expect(processView.root).toBe(catalog.baseDir);
  });
});
