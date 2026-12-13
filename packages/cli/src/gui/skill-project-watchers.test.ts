import fs from "node:fs";
import path from "node:path";
import { PROJECT_SKILL_REL_DIRS } from "@mokun/runtime";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it, vi } from "vitest";

import { ProjectSkillWatchers } from "./skill-projects.js";

describe("ProjectSkillWatchers", () => {
  it("watches a skill folder created after the project was first bound", async () => {
    const root = makeTempDirSync("mokun-skill-watch-");
    const skills = path.join(root, PROJECT_SKILL_REL_DIRS[0] ?? ".claude/skills");
    const changed = vi.fn();
    const watchers = new ProjectSkillWatchers(changed);
    watchers.sync([root]);

    fs.mkdirSync(skills, { recursive: true });
    // The next scope change re-syncs the same roots.
    watchers.sync([root]);
    await new Promise((resolve) => setTimeout(resolve, 300));
    changed.mockClear();
    fs.mkdirSync(path.join(skills, "orchard"));
    fs.writeFileSync(path.join(skills, "orchard", "SKILL.md"), "---\nname: orchard\n---\n");

    await vi.waitFor(() => expect(changed).toHaveBeenCalledWith(path.resolve(root)), {
      timeout: 5000
    });
    watchers.stop();
  });
});
