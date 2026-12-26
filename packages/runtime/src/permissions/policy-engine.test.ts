import { describe, expect, it } from "vitest";

import { parsePermissionRule } from "./permission-rule-parse.js";
import { PermissionPolicyEngine } from "./policy-engine.js";

describe("PermissionPolicyEngine", () => {
  it("uses explicit matching rule", () => {
    const engine = new PermissionPolicyEngine([
      {
        id: "allow-readme-edits",
        decision: "allow",
        tool: "fs.write",
        pathPrefix: "/repo/README.md"
      }
    ]);

    const result = engine.evaluate({
      risk: "medium",
      tool: "fs.write",
      path: "/repo/README.md"
    });

    expect(result.decision).toBe("allow");
    expect(result.matchedRuleId).toBe("allow-readme-edits");
  });

  it("falls back to ask for medium risk", () => {
    const engine = new PermissionPolicyEngine([]);
    expect(engine.evaluate({ risk: "medium", tool: "shell.exec" }).decision).toBe("ask");
  });
});

describe("policy engine — boundaries, precedence, settings rules", () => {
  it("a path prefix rule covers the folder, never a sibling with the same prefix", () => {
    const engine = new PermissionPolicyEngine([
      { id: "allow-b", decision: "allow", pathPrefix: "/a/b" }
    ]);
    expect(
      engine.evaluate({ tool: "workspace_create", risk: "medium", path: "/a/b/x.ts" }).decision
    ).toBe("allow");
    expect(
      engine.evaluate({ tool: "workspace_create", risk: "medium", path: "/a/bc/x.ts" }).decision
    ).toBe("ask");
  });

  it("a path prefix rule does not follow `..` out of the folder", () => {
    const engine = new PermissionPolicyEngine([
      { id: "allow-out", decision: "allow", pathPrefix: "/Users/me/out" },
      { id: "deny-ssh", decision: "deny", pathPrefix: "/Users/me/.ssh" }
    ]);
    const decide = (path: string) =>
      engine.evaluate({ tool: "workspace_create", risk: "medium", path }).decision;
    expect(decide("/Users/me/out/../.ssh/x")).toBe("deny");
    expect(decide("/Users/me/out/../other/x")).toBe("ask");
    expect(decide("/Users/me/out/./sub//x")).toBe("allow");
  });

  it("a folder allow needs every path inside; a folder deny fires on any", () => {
    const engine = new PermissionPolicyEngine([
      { id: "allow-out", decision: "allow", pathPrefix: "/Users/me/out" },
      { id: "deny-ssh", decision: "deny", pathPrefix: "/Users/me/.ssh" }
    ]);
    const decide = (paths: [string, ...string[]]) =>
      engine.evaluate({ tool: "workspace_create", risk: "medium", path: paths[0], paths }).decision;
    expect(decide(["/Users/me/out/a", "/Users/me/out/b"])).toBe("allow");
    expect(decide(["/Users/me/out/a", "/Users/me/private/b"])).toBe("ask");
    expect(decide(["/Users/me/out/a", "/Users/me/.ssh/id"])).toBe("deny");
  });

  it("deny wins over an earlier allow regardless of order", () => {
    const engine = new PermissionPolicyEngine([
      { id: "allow-all", decision: "allow", tool: "shell_exec" },
      { id: "deny-all", decision: "deny", tool: "shell_exec" }
    ]);
    expect(engine.evaluate({ tool: "shell_exec", risk: "medium" }).decision).toBe("deny");
  });

  it("applies settings rules only for the workspace they were loaded for", () => {
    const engine = new PermissionPolicyEngine([]);
    engine.setSettingsRules("/ws1", [parsePermissionRule("Bash(npm test:*)", "allow", "user")!]);
    const facts = { toolName: "shell_exec", command: "npm test" };
    const ws1 = engine.evaluate({
      tool: "shell_exec",
      risk: "medium",
      facts,
      workspaceRoot: "/ws1"
    });
    expect(ws1.decision).toBe("allow");
    expect(ws1.fromSettingsRule).toBe(true);
    expect(
      engine.evaluate({ tool: "shell_exec", risk: "medium", facts, workspaceRoot: "/ws2" }).decision
    ).toBe("ask");
  });

  it("adds dialog-remembered rules idempotently by id", () => {
    const engine = new PermissionPolicyEngine([]);
    engine.addRule({ id: "folder", decision: "allow", pathPrefix: "/a" });
    engine.addRule({ id: "folder", decision: "deny", pathPrefix: "/a" });
    expect(
      engine.evaluate({ tool: "workspace_create", risk: "medium", path: "/a/x" }).decision
    ).toBe("deny");
  });

  it("server-wide MCP allow rules grant only for the server the bridge resolves", () => {
    const engine = new PermissionPolicyEngine([]);
    engine.setSettingsRules("/ws", [parsePermissionRule("mcp__github", "allow", "user")!]);
    const owners: Record<string, string> = {
      mcp_github_list_issues: "github",
      mcp_github_enterprise_list_issues: "github_enterprise"
    };
    engine.setMcpServerIdResolver((name) => owners[name]);
    const decide = (toolName: string) =>
      engine.evaluate({
        tool: toolName,
        risk: "medium",
        facts: { toolName },
        workspaceRoot: "/ws"
      }).decision;
    expect(decide("mcp_github_list_issues")).toBe("allow");
    expect(decide("mcp_github_enterprise_list_issues")).toBe("ask");
    // Without a resolver the owner is unknown: no grant (fail closed).
    engine.setMcpServerIdResolver(undefined);
    expect(decide("mcp_github_list_issues")).toBe("ask");
  });

  it("asks the resolver for the owner in the calling session's own project", () => {
    const engine = new PermissionPolicyEngine([]);
    engine.setSettingsRules("/ws", [parsePermissionRule("mcp__github", "allow", "user")!]);
    // Only the chat of the first project has a `github` server.
    engine.setMcpServerIdResolver((_name, sessionId) =>
      sessionId === "chat-with-github" ? "github" : undefined
    );
    const decide = (sessionId: string) =>
      engine.evaluate({
        tool: "mcp_github_list_issues",
        risk: "medium",
        facts: { toolName: "mcp_github_list_issues" },
        workspaceRoot: "/ws",
        sessionId
      }).decision;
    expect(decide("chat-with-github")).toBe("allow");
    expect(decide("chat-of-another-project")).toBe("ask");
  });

  it("a folder remembered in one project answers only that project's calls", () => {
    const engine = new PermissionPolicyEngine([
      {
        id: "allow-write-path@alpha:/data/out",
        decision: "allow",
        pathPrefix: "/data/out",
        access: "write",
        project: "/p/alpha"
      },
      { id: "allow-write-path:/data/shared", decision: "allow", pathPrefix: "/data/shared" }
    ]);
    const call = (path: string, project?: string) => ({
      risk: "medium" as const,
      tool: "workspace_create",
      path,
      access: "write" as const,
      ...(project ? { project } : {})
    });
    const alpha = engine.forProject("/p/alpha");
    const beta = engine.forProject("/p/beta");
    expect(alpha.evaluate(call("/data/out/a.md")).decision).toBe("allow");
    expect(beta.evaluate(call("/data/out/a.md")).decision).toBe("ask");
    expect(engine.evaluate(call("/data/out/a.md")).decision).toBe("ask");
    // A rule without a project covers every project.
    expect(beta.evaluate(call("/data/shared/a.md")).decision).toBe("allow");
    // Views share live state: a rule added later applies to the existing view.
    engine.addRule({
      id: "allow-write-path@beta:/data/out",
      decision: "allow",
      pathPrefix: "/data/out",
      access: "write",
      project: "/p/beta"
    });
    expect(beta.evaluate(call("/data/out/a.md")).decision).toBe("allow");
  });
});

describe("policy engine — per-session grants", () => {
  const call = (sessionId: string | undefined) => ({
    tool: "mcp_linear_list_issues",
    risk: "medium" as const,
    workspaceRoot: "/ws",
    ...(sessionId ? { sessionId } : {}),
    facts: { toolName: "mcp_linear_list_issues", mcpServerId: "linear" }
  });
  const grant = (raw: string) => [parsePermissionRule(raw, "allow", "session")!];

  it("allows only in the granting session; another session in the workspace still asks", () => {
    const engine = new PermissionPolicyEngine([]);
    engine.setSessionRules("s1", grant("mcp__linear__list_issues"));
    const allowed = engine.evaluate(call("s1"));
    expect(allowed.decision).toBe("allow");
    expect(allowed.matchedRuleId).toBe("session:mcp__linear__list_issues");
    expect(engine.evaluate(call("s2")).decision).toBe("ask");
    expect(engine.evaluate(call(undefined)).decision).toBe("ask");
  });

  it("applies through a forProject view bound to the session", () => {
    const engine = new PermissionPolicyEngine([]);
    engine.setSessionRules("s1", grant("mcp__linear__list_issues"));
    expect(engine.forProject("/p", "s1").evaluate(call(undefined)).decision).toBe("allow");
    expect(engine.forProject("/p", "s2").evaluate(call(undefined)).decision).toBe("ask");
  });

  it("clear removes the grant and replace swaps the set", () => {
    const engine = new PermissionPolicyEngine([]);
    engine.setSessionRules("s1", grant("mcp__linear__list_issues"));
    engine.setSessionRules("s1", grant("mcp__notion"));
    expect(engine.evaluate(call("s1")).decision).toBe("ask");
    engine.setSessionRules("s1", grant("mcp__linear__list_issues"));
    engine.clearSessionRules("s1");
    expect(engine.evaluate(call("s1")).decision).toBe("ask");
  });

  it("never overrides a deny rule, and ignores non-allow rules passed as grants", () => {
    const engine = new PermissionPolicyEngine([]);
    engine.setSettingsRules("/ws", [parsePermissionRule("mcp__linear", "deny", "user")!]);
    engine.setSessionRules("s1", grant("mcp__linear__list_issues"));
    expect(engine.evaluate(call("s1")).decision).toBe("deny");

    const open = new PermissionPolicyEngine([]);
    open.setSessionRules("s1", [parsePermissionRule("mcp__linear", "deny", "session")!]);
    expect(open.evaluate(call("s1")).decision).toBe("ask");
  });
});

describe("session grant observer", () => {
  const facts = (toolName: string, command: string) => ({ toolName, command });

  it("is told which session grant allowed a call, once per evaluation", () => {
    const engine = new PermissionPolicyEngine([]);
    const used: Array<[string, string]> = [];
    engine.setSessionGrantObserver((sessionId, rule) => used.push([sessionId, rule]));
    engine.setSessionRules("s1", [parsePermissionRule("Bash(git status)", "allow", "session")!]);
    const view = engine.forProject("p", "s1");
    const decision = view.evaluate({
      tool: "shell_exec",
      risk: "medium",
      workspaceRoot: "/ws",
      facts: facts("shell_exec", "git status")
    });
    expect(decision.decision).toBe("allow");
    expect(used).toEqual([["s1", "Bash(git status)"]]);
  });

  it("stays silent for calls no session grant allowed", () => {
    const engine = new PermissionPolicyEngine([]);
    const used: string[] = [];
    engine.setSessionGrantObserver((_s, rule) => used.push(rule));
    engine.setSessionRules("s1", [parsePermissionRule("Bash(git status)", "allow", "session")!]);
    const view = engine.forProject("p", "s1");
    view.evaluate({
      tool: "shell_exec",
      risk: "medium",
      workspaceRoot: "/ws",
      facts: facts("shell_exec", "rm -rf x")
    });
    engine.forProject("p", "s2").evaluate({
      tool: "shell_exec",
      risk: "medium",
      workspaceRoot: "/ws",
      facts: facts("shell_exec", "git status")
    });
    expect(used).toEqual([]);
  });

  it("a remembered deny folder also fires on a write to a folder above it", () => {
    const engine = new PermissionPolicyEngine([
      { id: "d", decision: "deny", pathPrefix: "/ws/.github/workflows" }
    ]);
    const write = { tool: "workspace_delete", risk: "medium" as const, access: "write" as const };
    expect(
      engine.evaluate({ ...write, path: "/ws/.github", paths: ["/ws/.github"] }).decision
    ).toBe("deny");
    expect(engine.evaluate({ ...write, path: "/ws/docs", paths: ["/ws/docs"] }).decision).toBe(
      "ask"
    );
    // A read of the folder above is not a write to the ruled one.
    expect(
      engine.evaluate({
        tool: "workspace_read",
        risk: "low",
        access: "read",
        path: "/ws/.github",
        paths: ["/ws/.github"]
      }).decision
    ).toBe("allow");
  });
});

describe("policy engine — rule scope", () => {
  const decide = (engine: PermissionPolicyEngine, tool: string, access?: "read" | "write") =>
    engine.evaluate({ tool, risk: "medium", path: "/a/x", ...(access ? { access } : {}) }).decision;

  it("a rule for another tool or risk tier does not answer", () => {
    const engine = new PermissionPolicyEngine([
      { id: "tool", decision: "allow", tool: "workspace_read" },
      { id: "risk", decision: "deny", risk: "low" }
    ]);
    expect(decide(engine, "workspace_create")).toBe("ask");
    expect(decide(engine, "workspace_read")).toBe("allow");
  });

  it("a read remember answers reads and never writes", () => {
    const engine = new PermissionPolicyEngine([
      { id: "r", decision: "allow", pathPrefix: "/a", access: "read" }
    ]);
    expect(decide(engine, "workspace_read", "read")).toBe("allow");
    expect(decide(engine, "workspace_create", "write")).toBe("ask");
    expect(decide(engine, "workspace_create")).toBe("ask");
  });

  it("a weaker rule listed later does not override a deny, and only allows cover paths", () => {
    const engine = new PermissionPolicyEngine([
      { id: "deny", decision: "deny", pathPrefix: "/a" },
      { id: "allow", decision: "allow", pathPrefix: "/a" }
    ]);
    const denied = engine.evaluate({ tool: "workspace_create", risk: "medium", path: "/a/x" });
    expect(denied).toMatchObject({ decision: "deny", matchedRuleId: "deny" });
    expect(denied.coversPaths).toBeUndefined();
  });
});

describe("policy engine — what settings rules report", () => {
  const settings = (raw: string, decision: "allow" | "ask" | "deny" = "deny") => {
    const engine = new PermissionPolicyEngine([]);
    engine.setSettingsRules("/ws", [parsePermissionRule(raw, decision, "user")!]);
    return engine;
  };
  const call = (tool: string, facts: { command?: string; paths?: string[] }) => ({
    tool,
    risk: "medium" as const,
    workspaceRoot: "/ws",
    facts: { toolName: tool, ...facts }
  });

  it("a path allow rule covers the call's paths, a command allow rule does not", () => {
    const path = settings("Read(docs/**)", "allow").evaluate(
      call("workspace_read", { paths: ["docs/a.md"] })
    );
    expect(path).toMatchObject({ decision: "allow", coversPaths: true });
    const command = settings("Bash(npm test)", "allow").evaluate(
      call("shell_exec", { command: "npm test" })
    );
    expect(command.decision).toBe("allow");
    expect(command.coversPaths).toBeUndefined();
  });

  it("asks and says why when a deny rule cannot be checked", () => {
    expect(settings("Bash(rm:*)").evaluate(call("shell_exec", { command: "$CMD -rf x" }))).toEqual({
      decision: "ask",
      matchedRuleId: "user:Bash(rm:*)",
      reason: "Command cannot be checked against user permission rule Bash(rm:*)",
      fromSettingsRule: true
    });
    const reader = settings("Read(secrets/**)").evaluate(call("workspace_read", { paths: ["."] }));
    expect(reader.decision).toBe("ask");
    expect(reader.reason).toBe(
      "Call scope cannot be checked against user permission rule Read(secrets/**)"
    );
  });

  it("knows whether a deny or ask rule guards paths in this workspace", () => {
    expect(settings("Read(secrets/**)").guardsPaths("/ws")).toBe(true);
    expect(settings("Read(secrets/**)", "ask").guardsPaths("/ws")).toBe(true);
    expect(settings("Read(secrets/**)").guardsPaths("/other")).toBe(false);
    expect(settings("Read(docs/**)", "allow").guardsPaths("/ws")).toBe(false);
    expect(settings("Bash(rm:*)").guardsPaths("/ws")).toBe(false);
    const folder = (decision: "allow" | "deny") =>
      new PermissionPolicyEngine([{ id: "f", decision, pathPrefix: "/a" }]).guardsPaths("/ws");
    expect(folder("deny")).toBe(true);
    expect(folder("allow")).toBe(false);
  });

  it("withholds listed files under a denied or asked path, per decision and workspace", () => {
    const search = call("workspace_search", {});
    const denied = settings("Read(secrets/**)").deniedListing(search);
    expect(denied?.("secrets/a.txt")).toBe(true);
    expect(denied?.("src/a.ts")).toBe(false);
    const asked = settings("Read(secrets/**)", "ask");
    expect(asked.deniedListing(search)).toBeUndefined();
    expect(asked.deniedListing(search, "ask")?.("secrets/a.txt")).toBe(true);
    const engine = settings("Read(secrets/**)");
    expect(engine.deniedListing({ ...search, workspaceRoot: "/other" })).toBeUndefined();
    expect(engine.deniedListing({ tool: "workspace_search", risk: "low" })).toBeUndefined();
  });
});
