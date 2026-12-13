import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { handleSkillLoaderTool } from "./skill-loader-tool-handlers.js";
import { makeTempDirSync } from "@mokun/core/test-support";

describe("handleSkillLoaderTool load_skill", () => {
  const ack = {
    success: true,
    skillId: "impeccable",
    skillName: "impeccable",
    sourceDir: "/skills/impeccable",
    message: 'Loaded skill "impeccable".'
  };

  it("returns the skill body in the tool result, after the ack", async () => {
    const body =
      "[skill body: impeccable]\n## SKILL: impeccable\nFollow the brand register.\n[/skill body]";
    const loadSkill = vi.fn(async () => ({ ...ack, body }));
    const result = await handleSkillLoaderTool(
      "load_skill",
      { skill_id: "impeccable" },
      { loadSkill }
    );
    expect(loadSkill).toHaveBeenCalledWith("impeccable");
    expect(result).toBe(`${ack.message}\n\n${body}`);
  });

  it("points at read_skill_file when the body did not fit the budget", async () => {
    const result = await handleSkillLoaderTool(
      "load_skill",
      { skill_id: "impeccable" },
      { loadSkill: () => ack }
    );
    expect(result).toContain(ack.message);
    expect(result).toContain("read_skill_file");
    expect(result).not.toContain("[skill body");
  });

  it("returns failure JSON without treating the skill as loaded", async () => {
    const loadSkill = vi.fn(() => ({
      success: false,
      message: "Unknown skill"
    }));
    const result = await handleSkillLoaderTool(
      "load_skill",
      { skill_id: "missing" },
      {
        loadSkill
      }
    );
    expect(JSON.parse(result ?? "{}").success).toBe(false);
  });
});

describe("handleSkillLoaderTool read_skill_file", () => {
  function activePlugin(): { id: string; name: string; sourceDir: string } {
    const dir = makeTempDirSync("mokun-skill-loader-");
    mkdirSync(path.join(dir, "reference"), { recursive: true });
    writeFileSync(path.join(dir, "reference", "qa.md"), "# QA checklist");
    return { id: "tools:hook-development", name: "Hook Development", sourceDir: dir };
  }

  it("resolves skill_id by display name or bare plugin name, not only the exact id", async () => {
    const skill = activePlugin();
    const other = { id: "deck", name: "deck", sourceDir: "/nonexistent" };
    for (const key of ["Hook Development", "hook-development", "tools:hook-development"]) {
      const result = await handleSkillLoaderTool(
        "read_skill_file",
        { skill_id: key, path: "reference/qa.md" },
        { getActiveSkillPaths: () => [other, skill] }
      );
      expect(result).toContain("# QA checklist");
    }
  });

  it("reads the one active package that has the path when no skill is named", async () => {
    const result = await handleSkillLoaderTool(
      "read_skill_file",
      { path: "reference/qa.md" },
      { getActiveSkillPaths: () => [activePlugin(), { id: "deck", sourceDir: "/x" }] }
    );
    expect(result).toContain("# QA checklist");
  });

  it("says which active skills were looked in when none has the path", async () => {
    const result = await handleSkillLoaderTool(
      "read_skill_file",
      { path: "reference/missing.md" },
      { getActiveSkillPaths: () => [activePlugin(), { id: "deck", sourceDir: "/x" }] }
    );
    expect(JSON.parse(result ?? "{}").error).toContain("tools:hook-development, deck");
  });
});
