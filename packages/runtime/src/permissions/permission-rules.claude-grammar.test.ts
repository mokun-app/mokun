import os from "node:os";

import { describe, expect, it } from "vitest";

import { absoluteGlob } from "../tools/approval/permission-path-match.js";
import {
  evaluatePermissionRules,
  extractPermissionFacts,
  resolveRuleName,
  type PermissionCallFacts,
  type PermissionRuleDecision
} from "./permission-rules.js";
import { parsePermissionRule } from "./permission-rule-parse.js";

const ROOT = "/work/space";

function decideWith(
  rule: string,
  decision: PermissionRuleDecision,
  facts: PermissionCallFacts
): string | undefined {
  const parsed = parsePermissionRule(rule, decision, "project");
  return parsed ? evaluatePermissionRules([parsed], facts, ROOT, "linux")?.decision : undefined;
}

const shell = (command: string): PermissionCallFacts =>
  extractPermissionFacts("shell_exec", { command });

/** Rules as the Claude documentation spells them, each with a call a deny must catch. */
const CORPUS: Array<[string, PermissionCallFacts]> = [
  ["Bash(rm -rf *)", shell("rm -rf /tmp/x")],
  ["Bash(git push *)", shell("git push origin main")],
  ["Bash(git push *)", shell("git push")],
  ["Bash(curl *)", shell("curl http://x")],
  ["Bash(*)", shell("ls")],
  ["Bash(npm run test:*)", shell("npm run test --watch")],
  ["Bash(git * main)", shell("git push origin main")],
  ["Bash(git:*)", shell("git status")],
  ["bash(rm:*)", shell("rm x")],
  ["Shell(rm:*)", shell("rm x")],
  ["Bash", shell("anything")],
  ["PowerShell(Remove-Item:*)", shell("Remove-Item x")],
  ["Read(./secrets/**)", extractPermissionFacts("workspace_read", { path: "secrets/k" })],
  ["Read(secrets/**)", extractPermissionFacts("workspace_read", { path: "secrets/k" })],
  [
    "Read(//work/space/secrets/**)",
    extractPermissionFacts("workspace_read", { path: "secrets/k" })
  ],
  [
    "Read(~/.ssh/**)",
    extractPermissionFacts("workspace_read", { path: `${os.homedir()}/.ssh/id_rsa` })
  ],
  ["Read(~)", extractPermissionFacts("workspace_read", { path: os.homedir() })],
  ["Read(/secrets/**)", extractPermissionFacts("workspace_read", { path: "secrets/k" })],
  ["Edit(src/**)", extractPermissionFacts("workspace_replace", { path: "src/a.ts" })],
  ["Write(src/**)", extractPermissionFacts("workspace_create", { path: "src/a.ts" })],
  [
    "WebFetch(domain:example.com)",
    extractPermissionFacts("web_fetch", { url: "https://example.com/a" })
  ],
  ["mcp__github", { toolName: "mcp_github_create_issue", mcpServerId: "github" }],
  ["mcp__github__create_issue", { toolName: "mcp_github_create_issue", mcpServerId: "github" }],
  ["mcp__github__*", { toolName: "mcp_github_create_issue", mcpServerId: "github" }],
  ["mcp__github__create.issue", { toolName: "mcp_github_create_issue", mcpServerId: "github" }],
  ["mcp__git.hub", { toolName: "mcp_git_hub_x", mcpServerId: "git.hub" }]
];

describe("Claude-documented rules parse and fire as deny", () => {
  it.each(CORPUS)("%s", (rule, facts) => {
    expect(decideWith(rule, "deny", facts)).toBe("deny");
    expect(decideWith(rule, "ask", facts)).toBe("ask");
  });
});

describe("every deny / ask rule names a known tool", () => {
  it.each(["Terminal(rm:*)", "Bash2(x)", "Bаsh(rm:*)", "rm(x)", "Fetch(domain:a.com)"])(
    "%s does not parse",
    (rule) => {
      expect(parsePermissionRule(rule, "deny", "project")).toBeUndefined();
      expect(parsePermissionRule(rule, "ask", "project")).toBeUndefined();
    }
  );

  it.each([
    "Agent",
    "BashOutput",
    "EnterPlanMode",
    "ExitPlanMode",
    "KillShell",
    "ListMcpResourcesTool",
    "LSP",
    "Monitor",
    "NotebookRead",
    "ReadMcpResourceTool",
    "SendMessage",
    "Skill",
    "SlashCommand",
    "TaskCreate",
    "TaskGet",
    "TaskList",
    "TaskOutput",
    "TaskStop",
    "TaskUpdate",
    "ToolSearch",
    "Workflow"
  ])("Claude-only tool %s parses and matches nothing", (name) => {
    for (const decision of ["deny", "ask"] as const) {
      const parsed = parsePermissionRule(name, decision, "project");
      expect(parsed, name).toBeDefined();
      expect(parsed!.tools).toEqual([]);
    }
  });

  it.each(["Task", "TodoWrite", "WebSearch", "Grep", "Glob", "LS"])(
    "%s maps to a Mokun family",
    (name) => {
      expect(parsePermissionRule(name, "deny", "project")!.tools.length).toBeGreaterThan(0);
    }
  );

  it("resolves case and aliases", () => {
    expect(resolveRuleName("bash")).toBe("Bash");
    expect(resolveRuleName("shell")).toBe("Bash");
    expect(resolveRuleName("powershell")).toBe("Bash");
    expect(resolveRuleName("WORKSPACE_READ")).toBe("workspace_read");
    expect(resolveRuleName("nonsense")).toBeUndefined();
  });

  it("every corpus rule resolves to tools or an MCP server", () => {
    for (const [rule] of CORPUS) {
      const parsed = parsePermissionRule(rule, "deny", "project")!;
      expect(parsed.tools.length > 0 || parsed.mcpPrefix !== undefined, rule).toBe(true);
    }
  });
});

describe("shell wildcards", () => {
  it("a trailing ` *` is a word-bounded prefix", () => {
    expect(decideWith("Bash(git push *)", "deny", shell("git pushx"))).toBeUndefined();
    expect(decideWith("Bash(git push *)", "deny", shell("echo hi && git push -f"))).toBe("deny");
    expect(decideWith("Bash(git push *)", "deny", shell("sudo git push -f"))).toBe("deny");
  });

  it("an inner wildcard never spans commands", () => {
    expect(decideWith("Bash(git * --force)", "deny", shell("git push --force"))).toBe("deny");
    expect(
      decideWith("Bash(git * --force)", "deny", shell("git status; echo --force"))
    ).toBeUndefined();
    expect(decideWith("Bash(git * --force)", "deny", shell('git commit -m "a|b" --force'))).toBe(
      "deny"
    );
  });

  it("a glob without a space matches by characters", () => {
    expect(decideWith("Bash(ls*)", "deny", shell("lsof -i"))).toBe("deny");
  });

  it("allow wildcards cover every segment and nothing hidden", () => {
    expect(decideWith("Bash(npm run *)", "allow", shell("npm run build"))).toBe("allow");
    expect(
      decideWith("Bash(npm run *)", "allow", shell("npm run build && rm -rf x"))
    ).toBeUndefined();
    expect(decideWith("Bash(npm run *)", "allow", shell("npm run $(evil)"))).toBeUndefined();
    expect(decideWith("Bash(npm run *)", "allow", shell("npm run b > out.txt"))).toBeUndefined();
    expect(decideWith("Bash(npm * build)", "allow", shell("npm run build"))).toBe("allow");
    expect(parsePermissionRule("Bash(*)", "allow", "user")).toBeUndefined();
    expect(parsePermissionRule("Bash(* x)", "allow", "user")).toBeUndefined();
  });

  it("a star inside a prefix form is rejected", () => {
    expect(parsePermissionRule("Bash(a*:*)", "deny", "project")).toBeUndefined();
  });
});

describe("MCP rule names", () => {
  it("maps dotted ids like the bridge does and widens `__*` to the server", () => {
    const rule = parsePermissionRule("mcp__github__*", "deny", "project")!;
    expect(rule.mcpPrefix).toBe("mcp_github_");
    expect(parsePermissionRule("mcp__a.b__c:d", "deny", "project")!.tools).toEqual(["mcp_a_b_c_d"]);
    expect(parsePermissionRule("mcp__*", "deny", "project")).toBeUndefined();
    expect(parsePermissionRule("mcp__git*__x", "deny", "project")).toBeUndefined();
    expect(parsePermissionRule("mcp__github__tool(x)", "allow", "user")).toBeUndefined();
  });
});

describe("Windows rule paths", () => {
  it("reads backslashes and drive case as separators", () => {
    expect(absoluteGlob(".\\src\\gen\\**", "C:/w", "win32")).toBe("C:/w/src/gen/**");
    expect(absoluteGlob("secrets\\**", "C:/w", "win32")).toBe("C:/w/secrets/**");
    expect(absoluteGlob("c:\\Users\\me\\.ssh\\**", "C:/w", "win32")).toBe("C:/Users/me/.ssh/**");
  });

  it("keeps the backslash a literal character on POSIX", () => {
    expect(absoluteGlob("a\\*b", "/w", "linux")).toBe("/w/a[\\\\]*b");
  });
});

describe("home forms", () => {
  it("`~` is the home folder and `~user` is not a rule path", () => {
    expect(absoluteGlob("~", ROOT, "linux")).toBe(os.homedir().replace(/\\/g, "/"));
    expect(parsePermissionRule("Read(~root/.ssh/**)", "deny", "project")).toBeUndefined();
    expect(parsePermissionRule("Read(~/.ssh/**)", "deny", "project")).toBeDefined();
  });
});
