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

  it("delegates conditionally and otherwise runs inline", () => {
    const skill = { name: "Deep Research", executionContext: "fork" as const, agent: "Explore" };
    const directive = formatSkillForkDirective(skill);
    expect(directive).toContain("`spawn_subagent`");
    expect(directive).toContain('agent_type: "explore"');
    expect(directive).toContain("`prompt`");
    expect(directive).toContain("Otherwise");
    expect(formatSkillForkDirective({ name: "x" })).toBe("");
  });
});
