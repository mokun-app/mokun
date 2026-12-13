import { describe, expect, it } from "vitest";
import { inferSkillModeFromPath, skillMatchesSurface } from "./skill-surface.js";

describe("skill-surface", () => {
  it("matches chat-only and code-only skills to their surfaces", () => {
    expect(skillMatchesSurface("chat", "chat")).toBe(true);
    expect(skillMatchesSurface("chat", "code")).toBe(false);
    expect(skillMatchesSurface(undefined, "chat")).toBe(true);
    expect(skillMatchesSurface("all", "code")).toBe(true);
  });

  it("infers chat mode from skills-chat directories", () => {
    expect(inferSkillModeFromPath("/Users/me/.config/mokun/skills-chat/deck/SKILL.md")).toBe(
      "chat"
    );
    expect(inferSkillModeFromPath("/project/.mokun/skills-code/foo/SKILL.md")).toBe("code");
    expect(inferSkillModeFromPath("/project/.mokun/skills/foo/SKILL.md")).toBeUndefined();
  });
});
