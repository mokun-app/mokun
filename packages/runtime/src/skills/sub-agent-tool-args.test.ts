import { describe, expect, it } from "vitest";

import {
  normalizeSubAgentType,
  parseSpawnSubAgentArgs,
  parseSubAgentTaskArgs
} from "./sub-agent-tool-args.js";

describe("parseSpawnSubAgentArgs model", () => {
  it("reads the requested model id and omits it when absent or blank", () => {
    const parse = (extra: Record<string, unknown>) =>
      parseSpawnSubAgentArgs(JSON.stringify({ prompt: "Look", agent_type: "explore", ...extra }));
    expect(parse({ model: " nimbus-mini " })?.model).toBe("nimbus-mini");
    expect(parse({})).not.toHaveProperty("model");
    expect(parse({ model: "  " })).not.toHaveProperty("model");
    expect(parse({ model: "shared-1", provider: " Other Co " })?.provider).toBe("Other Co");
    expect(parse({ model: "shared-1" })).not.toHaveProperty("provider");
  });
});

describe("parseSpawnSubAgentArgs", () => {
  it("reads the native shape", () => {
    expect(
      parseSpawnSubAgentArgs(
        JSON.stringify({
          prompt: "Trace the token refresh and report every caller.",
          description: "Trace token refresh",
          agent_type: "explore",
          background: true,
          ctx_files: ["src/auth.ts"]
        })
      )
    ).toEqual({
      prompt: "Trace the token refresh and report every caller.",
      description: "Trace token refresh",
      agentType: "explore",
      background: true,
      ctxFiles: ["src/auth.ts"]
    });
  });

  it("accepts Claude Task vocabulary and the retired goal / coder / planner spellings", () => {
    expect(
      parseSpawnSubAgentArgs(JSON.stringify({ prompt: "p", subagent_type: "Explore" }))?.agentType
    ).toBe("explore");
    const legacy = parseSpawnSubAgentArgs(JSON.stringify({ goal: "fix it", agent_type: "coder" }));
    expect(legacy?.prompt).toBe("fix it");
    expect(legacy?.agentType).toBe("general");
    expect(
      parseSpawnSubAgentArgs(JSON.stringify({ goal: "plan it", agent_type: "planner" }))?.agentType
    ).toBe("explore");
  });

  it("recovers near-JSON and stringified arguments from small models", () => {
    expect(
      parseSpawnSubAgentArgs('{"prompt": "fix \\"x\\"", "agent_type": "general",}')?.prompt
    ).toBe('fix "x"');
    expect(
      parseSpawnSubAgentArgs(JSON.stringify(JSON.stringify({ prompt: "p", background: "true" })))
        ?.background
    ).toBe(true);
  });

  it("returns null without a brief", () => {
    expect(parseSpawnSubAgentArgs(JSON.stringify({ agent_type: "general" }))).toBeNull();
  });
});

describe("parseSubAgentTaskArgs", () => {
  it("parses every action and infers message from a bare message", () => {
    expect(parseSubAgentTaskArgs('{"action":"list"}')).toEqual({ action: "list" });
    expect(parseSubAgentTaskArgs('{"to":"Kern","message":"also check tests"}')).toEqual({
      action: "message",
      agentId: "Kern",
      message: "also check tests"
    });
    expect(parseSubAgentTaskArgs('{"action":"wait","background":"true"}')).toEqual({
      action: "wait",
      background: true
    });
  });

  it("rejects incomplete calls with an actionable error", () => {
    expect(parseSubAgentTaskArgs('{"action":"message","agent_id":"a"}')).toHaveProperty("error");
    expect(parseSubAgentTaskArgs('{"action":"stop"}')).toHaveProperty("error");
    expect(parseSubAgentTaskArgs("{}")).toHaveProperty("error");
  });
});

describe("normalizeSubAgentType", () => {
  it("maps read-only aliases to explore and everything else to general", () => {
    for (const alias of ["explore", "Plan", "planner", "reviewer"]) {
      expect(normalizeSubAgentType(alias)).toBe("explore");
    }
    for (const other of ["general", "general-purpose", "coder", undefined, 3]) {
      expect(normalizeSubAgentType(other)).toBe("general");
    }
  });
});
