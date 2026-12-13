import { describe, expect, it, vi } from "vitest";

import { skillIpcDeps } from "./ipc-deps-skills.js";

type Ctx = Parameters<typeof skillIpcDeps>[0];

function makeCtx(skills: Array<Record<string, unknown>>) {
  return {
    skillService: {
      discover: vi.fn(),
      listMeta: vi.fn(() => skills),
      getById: vi.fn((id: string) => skills.find((skill) => skill.id === id))
    }
  } as unknown as Ctx;
}

const builtinSkill = {
  id: "design-orbit-board",
  name: "Orbit board",
  description: "Lays out an orbit board.",
  content: "Body",
  source: "builtin"
};
const globalSkill = {
  id: "tidy-notes",
  name: "Tidy notes",
  description: "Tidies meeting notes.",
  content: "Body",
  source: "global"
};
const projectSkill = {
  id: "release-checklist",
  name: "Release checklist",
  description: "Walks through a release.",
  content: "Body",
  source: "project"
};

describe("skillIpcDeps listSkills", () => {
  it("omits bundled skills, which design projects activate structurally", async () => {
    const ctx = makeCtx([builtinSkill, globalSkill, projectSkill]);
    const rows = await skillIpcDeps(ctx).listSkills();
    expect(rows.map((row) => row.id)).toEqual(["tidy-notes", "release-checklist"]);
    expect(rows[0]).toMatchObject({ source: "global" });
    expect(rows[1]).toMatchObject({ source: "project" });
    expect(rows[0]).not.toHaveProperty("enabled");
  });

  it("still serves a bundled skill by id", () => {
    const ctx = makeCtx([builtinSkill, globalSkill]);
    expect(skillIpcDeps(ctx).getSkill("design-orbit-board")).toMatchObject({
      id: "design-orbit-board",
      source: "builtin"
    });
  });
});
