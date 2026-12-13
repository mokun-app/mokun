import { describe, expect, it } from "vitest";
import { buildSkillTurnDirectives } from "./skill-turn-directives.js";

describe("skill-turn-directives", () => {
  const visualSkill = {
    id: "example-visual-skill",
    name: "Example visual output skill",
    description: "Builds self-contained HTML deliverables",
    ownsOutput: true
  };

  it("includes generic skill-owned deliverable guidance", () => {
    const text = buildSkillTurnDirectives({
      activeSkills: [visualSkill],
      messages: [],
      hasDocumentAttachments: false
    });
    expect(text).toContain("do **not** call `load_skill`");
    expect(text).toContain("skill_output/");
    expect(text).toContain("SKILL.md");
    expect(text).toContain("questions` array");
    expect(text).toContain("Do **not** preload every");
    expect(text).toContain("--- MOKUN LLM RECOVERY ---");
    expect(text).toContain("authority on that vocabulary");
    expect(text).not.toContain("skill_fidelity");
    // One skill's conventions never become directives for every skill.
    expect(text).not.toMatch(/build_deck|_src_|data-shape|≤2 `reference/);
    expect(text).not.toContain("abort mid-stream");
  });
});
