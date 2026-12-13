import { describe, expect, it } from "vitest";

import { getStaticSubAgentPrompt } from "./prompts.js";

describe("sub-agent prompt judgment", () => {
  it("allows safe investigation and stops only for material ambiguity", () => {
    for (const type of ["general", "explore"] as const) {
      const prompt = getStaticSubAgentPrompt(type, 50);
      expect(prompt).toContain("safe, read-only checks");
      expect(prompt).toContain("materially changes product scope");
      expect(prompt).not.toContain("If you encounter any issue or ambiguity, **immediately stop**");
    }
  });

  it("is autonomous: explores itself instead of trusting a router's state", () => {
    const prompt = getStaticSubAgentPrompt("general", 50);
    expect(prompt).toContain("Explore the repository yourself");
    expect(prompt).not.toMatch(/router/i);
    expect(prompt).not.toContain('Minimize "exploration" turns');
  });

  it("aligns edit tools with the parent ladder and leaves full verification to the parent", () => {
    const prompt = getStaticSubAgentPrompt("general", 50);
    expect(prompt).toContain("workspace_replace_symbol");
    expect(prompt).not.toContain("src/styles/base.css");
    expect(prompt).toContain("do not run `workspace_verify_project`");
    expect(prompt).toContain("narrowest check that proves your change");
  });

  it("tells both types that a later main-agent message resumes the conversation", () => {
    for (const type of ["general", "explore"] as const) {
      const prompt = getStaticSubAgentPrompt(type, 50);
      expect(prompt).toContain("MESSAGE FROM THE MAIN AGENT");
      expect(prompt).toContain("sub_agent_result");
    }
    expect(getStaticSubAgentPrompt("explore", 50)).toContain("never modify the workspace");
  });

  it("tells both types their turn budget and that the limit ends in a report turn", () => {
    for (const type of ["general", "explore"] as const) {
      expect(getStaticSubAgentPrompt(type, 37)).toContain("You have 37 turns per run");
      expect(getStaticSubAgentPrompt(type, 37)).toBe(getStaticSubAgentPrompt(type, 37));
    }
  });
});

describe("sub-agent prompt tool names", () => {
  it("names only the tools the agent is given", () => {
    const prompt = getStaticSubAgentPrompt("general", 50, new Set(["workspace_replace"]));
    expect(prompt).toContain("`workspace_replace`");
    for (const absent of [
      "workspace_create",
      "workspace_append",
      "workspace_replace_symbol",
      "workspace_edit_anchored",
      "workspace_verify_project",
      "web_search"
    ]) {
      expect(prompt, absent).not.toContain(absent);
    }
    expect(getStaticSubAgentPrompt("explore", 50, new Set())).not.toContain("web_search");
  });

  it("stays byte-equal to the full-surface prompt when every tool is offered", () => {
    expect(getStaticSubAgentPrompt("general", 50)).toContain("`workspace_edit_anchored`");
  });
});
