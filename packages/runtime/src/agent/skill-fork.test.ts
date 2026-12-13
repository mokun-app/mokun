import { describe, expect, it } from "vitest";

import { parseSpawnSubAgentArgs } from "./orchestrator/sub-agent-tool-args.js";
import { forkSkillSpawnCall, loadSkillCallTarget } from "./skill-fork.js";

const loadSkill = (args: unknown) => ({
  id: "call-7",
  type: "function" as const,
  function: { name: "load_skill", arguments: JSON.stringify(args) }
});

describe("host-side skill fork", () => {
  it("reads the skill a load_skill call names, and nothing else", () => {
    expect(loadSkillCallTarget(loadSkill({ skill_id: " audit " }))).toBe("audit");
    expect(loadSkillCallTarget(loadSkill({ name: "audit" }))).toBe("audit");
    expect(
      loadSkillCallTarget({
        ...loadSkill({ skill_id: "x" }),
        function: { name: "workspace_read", arguments: "{}" }
      })
    ).toBeUndefined();
    expect(
      loadSkillCallTarget({ ...loadSkill({}), function: { name: "load_skill", arguments: "{" } })
    ).toBeUndefined();
  });

  it("reads a load_skill call whose arguments the model double-encoded", () => {
    const doubled = JSON.stringify(JSON.stringify({ skill_id: "audit" }));
    expect(
      loadSkillCallTarget({
        ...loadSkill({}),
        function: { name: "load_skill", arguments: doubled }
      })
    ).toBe("audit");
  });

  it("turns the call into a spawn with the same id, the skill's agent type and the user's task", () => {
    const spawn = forkSkillSpawnCall(
      loadSkill({ skill_id: "audit" }),
      { name: "Security Audit", agent: "Explore" },
      "check the auth module"
    );
    expect(spawn.id).toBe("call-7");
    expect(spawn.function.name).toBe("spawn_subagent");
    const args = parseSpawnSubAgentArgs(spawn.function.arguments)!;
    expect(args.agentType).toBe("explore");
    expect(args.prompt).toContain('Follow the "Security Audit" skill');
    expect(args.prompt).toContain("check the auth module");
  });
});
