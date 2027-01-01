import { describe, expect, it } from "vitest";
import { pluginMcpServerName } from "./plugin-mcp-name.js";

import {
  compileSkillHookToolMatcher,
  describeSkillHookToolMatch,
  translateSkillHookToolMatcher,
  type SkillHookToolMatch
} from "./skill-hook-matcher.js";

function ok(matcher: string | undefined): SkillHookToolMatch | undefined {
  const result = translateSkillHookToolMatcher(matcher);
  if (!result.supported) throw new Error(result.reason);
  return result.match;
}

function reason(matcher: string): string {
  const result = translateSkillHookToolMatcher(matcher);
  if (result.supported) throw new Error(`${matcher} unexpectedly supported`);
  return result.reason;
}

/** Whether a compiled runner matcher fires on `tool` (the runner's own semantics). */
function fires(matcher: string | undefined, tool: string): boolean {
  if (matcher === undefined) return true;
  if (/^[A-Za-z0-9_|-]+$/.test(matcher)) return matcher.split("|").includes(tool);
  return new RegExp(matcher).test(tool);
}

describe("translateSkillHookToolMatcher", () => {
  it("projects Bash / Write / Edit / MultiEdit onto the tools doing the same invocation", () => {
    expect(ok("Bash")?.tools).toEqual(["shell_exec", "shell_start"]);
    expect(ok("^Bash$")).toEqual(ok("Bash"));
    const editWrite = ok("(Edit|Write)")!.tools;
    expect(editWrite).toContain("workspace_create");
    expect(editWrite).toContain("workspace_replace");
    expect(editWrite).not.toContain("workspace_delete");
    expect(ok("Edit|Write")).toEqual(ok("^(?:Edit|Write)$"));
    expect(ok("MultiEdit")?.tools).toEqual(ok("Edit")?.tools);
    expect(ok("shell_start")).toEqual({ tools: ["shell_start"], mcp: [] });
    for (const all of [undefined, "", "*", ".*"]) expect(ok(all)).toBeUndefined();
  });

  it("projects Read and Grep onto the whole read and search tool", () => {
    expect(ok("Read|Grep")?.tools).toEqual(["workspace_read", "workspace_search"]);
    expect(ok("Edit, Write")).toEqual(ok("Edit|Write"));
  });

  it("marks reading / task aliases and broad frontdoor projections unsupported", () => {
    for (const name of [
      "NotebookRead",
      "NotebookEdit",
      "KillShell",
      "BashOutput",
      "TodoWrite",
      "Glob"
    ]) {
      expect(reason(name), name).toMatch(/no exact Mokun hook equivalent|names no Mokun tool/);
    }
    // `Notebook.*` used to reach workspace_read (every read); `Bash.*` covers BashOutput.
    expect(reason("Notebook.*")).toContain("NotebookRead");
    expect(reason("Bash.*")).toContain("BashOutput");
    // A legacy Mokun name reached only through a wider frontdoor names the frontdoor.
    expect(reason("shell_read")).toContain("`shell_task`");
    expect(reason("project_map")).toContain("`workplan`");
    for (const matcher of ["Ba[s]h", "(?!Read).*", "Edit|NotebookEdit", "Bash|.+"]) {
      expect(translateSkillHookToolMatcher(matcher).supported, matcher).toBe(false);
    }
  });

  it("maps MCP tools exactly and bounds server scopes by the exact server id", () => {
    expect(ok("mcp__github__create_issue")).toEqual({
      tools: ["mcp_github_create_issue"],
      mcp: []
    });
    expect(ok("mcp__github__.*")).toEqual({
      tools: [],
      mcp: [{ server: "github", toolPrefix: "" }]
    });
    expect(ok("mcp__github__get_.*")?.mcp).toEqual([{ server: "github", toolPrefix: "get_" }]);
    // Claude server names may contain `_`.
    expect(ok("mcp__my_server__.*")?.mcp).toEqual([{ server: "my_server", toolPrefix: "" }]);
    // A plugin's hook names the server the plugin brought, which Mokun runs as `<plugin>-<server>`.
    expect(ok("mcp__plugin_asana_asana__create_task")?.tools).toEqual([
      "mcp_asana-asana_create_task"
    ]);
    expect(ok("mcp__plugin_kit_db_main__.*")?.mcp).toEqual([
      { server: pluginMcpServerName("kit", "db_main"), toolPrefix: "" }
    ]);
    expect(ok("mcp_github_.*")?.mcp).toEqual([{ server: "github", toolPrefix: "" }]);
    expect(ok("mcp_github_search")?.tools).toEqual(["mcp_github_search"]);
    // An empty tool part names nothing (it used to compile to a matcher that never fires).
    expect(reason("mcp__gh__")).toContain("names no tool");

    const scoped = compileSkillHookToolMatcher(ok("mcp__github__.*"), [
      "github",
      "github_enterprise"
    ]);
    expect(fires(scoped, "mcp_github_search")).toBe(true);
    expect(fires(scoped, "mcp_github_enterprise_search")).toBe(false);
    expect(fires(scoped, "mcp_githubx_search")).toBe(false);
    const mixed = compileSkillHookToolMatcher(ok("Bash|mcp__github__get_.*"), ["github"]);
    expect(fires(mixed, "shell_exec")).toBe(true);
    expect(fires(mixed, "mcp_github_get_issue")).toBe(true);
    expect(fires(mixed, "mcp_github_create_issue")).toBe(false);
    expect(fires(mixed, "shell_task")).toBe(false);
    expect(compileSkillHookToolMatcher(ok("Bash"))).toBe("shell_exec|shell_start");
  });

  it("describes the resolved projection shown next to the declared matcher", () => {
    expect(describeSkillHookToolMatch(undefined)).toBe("every tool");
    expect(describeSkillHookToolMatch(ok("Bash|mcp__github__.*"))).toBe(
      'shell_exec, shell_start, every tool of MCP server "github"'
    );
  });
});
