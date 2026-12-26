import { describe, expect, it } from "vitest";

import { createPermissionMiddleware } from "../agent/permission/permission-middleware.js";
import { parsePermissionRule } from "../permissions/permission-rule-parse.js";
import { PermissionPolicyEngine } from "../permissions/policy-engine.js";
import { createMcpToolOwnership, type McpOwnedTool } from "./mcp-tool-ownership.js";

const ROOT = "/work/project";

const tools: McpOwnedTool[] = [
  { name: "mcp_github_x", serverId: "github" },
  { name: "mcp_github_enterprise_x", serverId: "github_enterprise" },
  { name: "mcp_docs_search", serverId: "docs", readOnly: true }
];

function call(name: string) {
  return { id: `call-${name}`, type: "function" as const, function: { name, arguments: "{}" } };
}

describe("createMcpToolOwnership", () => {
  it("resolves the owning server from the bridge list, not the name", () => {
    const ownership = createMcpToolOwnership(() => tools);
    expect(ownership.serverIdOf("mcp_github_enterprise_x")).toBe("github_enterprise");
    expect(ownership.serverIdOf("mcp_unknown_tool")).toBeUndefined();
    expect(ownership.serverIdOf("workspace_read")).toBeUndefined();
  });

  it("reads a replaced live list on the next lookup", () => {
    let live: readonly McpOwnedTool[] = tools;
    const ownership = createMcpToolOwnership(() => live);
    expect(ownership.isReadOnly("mcp_docs_search")).toBe(true);
    live = tools.filter((tool) => tool.serverId !== "docs");
    expect(ownership.isReadOnly("mcp_docs_search")).toBe(false);
  });

  it("lets a server-wide allow rule grant only its own server's tools", () => {
    const engine = new PermissionPolicyEngine([]);
    engine.setSettingsRules(ROOT, [parsePermissionRule("mcp__github", "allow", "user")!]);
    engine.setMcpServerIdResolver(createMcpToolOwnership(() => tools).serverIdOf);
    const evaluate = (toolName: string) =>
      engine.evaluate({ tool: toolName, risk: "medium", workspaceRoot: ROOT, facts: { toolName } })
        .decision;
    expect(evaluate("mcp_github_x")).toBe("allow");
    expect(evaluate("mcp_github_enterprise_x")).toBe("ask");
  });

  it("plan mode runs a declared read-only MCP tool and refuses any other", async () => {
    const ownership = createMcpToolOwnership(() => tools);
    const middleware = createPermissionMiddleware(
      new PermissionPolicyEngine([]),
      { ask: async () => true },
      {},
      undefined,
      undefined,
      undefined,
      ROOT,
      undefined,
      () => "low",
      () => ({
        osSandboxActive: false,
        shellAutoApprove: false,
        allowedCommands: [],
        approvalMode: "plan",
        isMcpToolReadOnly: ownership.isReadOnly
      })
    );
    const run = middleware(async () => "ran")!;
    expect(await run(call("mcp_docs_search"))).toBe("ran");
    expect(await run(call("mcp_github_x"))).toMatch(/^\[plan mode\]/);
  });
});
