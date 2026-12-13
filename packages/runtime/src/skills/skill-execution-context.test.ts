import { describe, expect, it } from "vitest";

import {
  formatSkillForkDirective,
  mapSkillAgentToSubAgentType,
  parseSkillExecutionContext
} from "./skill-execution-context.js";

describe("skill execution context", () => {
  it("parses only `fork`", () => {
    expect(parseSkillExecutionContext("fork")).toBe("fork");
    expect(parseSkillExecutionContext(" Fork ")).toBe("fork");
    expect(parseSkillExecutionContext("inline")).toBeUndefined();
    expect(parseSkillExecutionContext(undefined)).toBeUndefined();
  });

  it("maps Claude agents onto spawn_subagent agent types", () => {
    expect(mapSkillAgentToSubAgentType(undefined)).toBe("general");
    expect(mapSkillAgentToSubAgentType("general-purpose")).toBe("general");
    expect(mapSkillAgentToSubAgentType("Explore")).toBe("explore");
    expect(mapSkillAgentToSubAgentType("Plan")).toBe("explore");
    expect(mapSkillAgentToSubAgentType("my-custom-agent")).toBe("general");
  });

  it("delegates conditionally on code and runs inline on chat", () => {
    const skill = { name: "Deep Research", executionContext: "fork" as const, agent: "Explore" };
    const code = formatSkillForkDirective(skill, "code");
    expect(code).toContain("`spawn_subagent`");
    expect(code).toContain('agent_type: "explore"');
    expect(code).toContain("`prompt`");
    expect(code).toContain("Otherwise");
    const chat = formatSkillForkDirective(skill, "chat");
    expect(chat).not.toContain("spawn_subagent");
    expect(chat).toContain("follow the skill directly");
    expect(formatSkillForkDirective({ name: "x" }, "code")).toBe("");
  });
});
