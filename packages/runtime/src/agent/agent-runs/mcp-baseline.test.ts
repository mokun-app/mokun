import { describe, expect, it } from "vitest";

import { extractPermissionFacts } from "../../permissions/permission-facts.js";
import { PermissionPolicyEngine } from "../../permissions/policy-engine.js";
import { mcpBaselineRules } from "./mcp-baseline.js";

function enableCall(sessionId: string, args: Record<string, unknown>) {
  return {
    tool: "enable_mcp_server",
    risk: "medium" as const,
    workspaceRoot: "/ws",
    sessionId,
    facts: extractPermissionFacts("enable_mcp_server", args)
  };
}

describe("mcpBaselineRules", () => {
  it("derives one rule per server a grant names, server-wide or per tool", () => {
    const rules = mcpBaselineRules([
      "mcp__linear",
      "mcp__notion__search",
      "mcp__notion__fetch",
      "WebSearch",
      "Read(//data/**)"
    ]);
    expect(rules.map((rule) => rule.mcpServer)).toEqual(["linear", "notion"]);
    expect(rules.every((rule) => rule.decision === "allow")).toBe(true);
  });

  it("derives nothing without an MCP grant", () => {
    expect(mcpBaselineRules(["WebSearch", "Bash(git status:*)"])).toEqual([]);
    expect(mcpBaselineRules([])).toEqual([]);
  });

  it("lets a run load exactly its configured servers unasked", () => {
    const engine = new PermissionPolicyEngine([]);
    engine.setSessionRules("run", mcpBaselineRules(["mcp__linear", "mcp__notion__search"]));
    expect(engine.evaluate(enableCall("run", { server: "linear" })).decision).toBe("allow");
    expect(engine.evaluate(enableCall("run", { server: "notion" })).decision).toBe("allow");
    expect(engine.evaluate(enableCall("run", { server: "github" })).decision).toBe("ask");
    expect(engine.evaluate(enableCall("run", {})).decision).toBe("ask");
    expect(engine.evaluate(enableCall("other", { server: "linear" })).decision).toBe("ask");
  });

  it("does not widen the grant to the server's tools", () => {
    const engine = new PermissionPolicyEngine([]);
    engine.setSessionRules("run", mcpBaselineRules(["mcp__linear__list_issues"]));
    const call = {
      tool: "mcp_linear_create_issue",
      risk: "medium" as const,
      workspaceRoot: "/ws",
      sessionId: "run",
      facts: { toolName: "mcp_linear_create_issue", mcpServerId: "linear" }
    };
    expect(engine.evaluate(call).decision).toBe("ask");
  });
});
