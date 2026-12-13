import { describe, expect, it } from "vitest";

import {
  OBSERVE_ONLY_BUILTIN_TOOLS,
  READ_ONLY_BUILTIN_TOOLS
} from "../../tools/tool-effects-read-only.js";
import { TOOL_EFFECTS, getToolEffects } from "../../tools/tool-effects.js";
import { exploreCallReadOnly, filterToolsForRole } from "./tool-utils.js";
import type { ToolDescriptor } from "./types.js";

const tool = (name: string): ToolDescriptor => ({ name, execute: async () => "" });

describe("explore sub-agent is read-only", () => {
  it("drops writers, unknown-effect MCP tools and the sub-agent tools from the schema", () => {
    const names = filterToolsForRole(
      [
        ...[
          "workspace_read",
          "workspace_replace",
          "shell_exec",
          "git",
          "mcp_github_create_issue",
          "mcp_codegraph_codegraph_explore",
          "spawn_subagent",
          "subagent_task"
        ].map(tool),
        { ...tool("mcp_docs_search"), readOnly: true }
      ],
      "explore"
    ).map((t) => t.name);
    // Read-only is a declaration (readOnlyHint / host-declared server), never
    // a tool name: an undeclared CodeGraph tool is withheld like any MCP tool.
    expect(names).toEqual(["workspace_read", "git", "mcp_docs_search"]);
  });

  it("refuses repository mutations through selector frontdoors per call", () => {
    expect(exploreCallReadOnly("git", JSON.stringify({ action: "commit", message: "x" }))).toBe(
      false
    );
    expect(exploreCallReadOnly("git", JSON.stringify({ action: "diff" }))).toBe(true);
    expect(exploreCallReadOnly("workspace_read", JSON.stringify({ path: "a.ts" }))).toBe(true);
    expect(exploreCallReadOnly("browser", JSON.stringify({ action: "click", ref: "e1" }))).toBe(
      false
    );
    expect(exploreCallReadOnly("shell_stdin", JSON.stringify({ input: "rm -rf src" }))).toBe(false);
    expect(exploreCallReadOnly("shell_exec", JSON.stringify({ command: "rm -rf src" }))).toBe(
      false
    );
    expect(exploreCallReadOnly("shell_exec", JSON.stringify({ command: "git status" }))).toBe(true);
  });

  it("keeps the full surface minus sub-agent tools for general agents", () => {
    const names = filterToolsForRole(
      ["workspace_replace", "mcp_github_create_issue", "spawn_subagent"].map(tool),
      "general"
    ).map((t) => t.name);
    expect(names).toEqual(["workspace_replace", "mcp_github_create_issue"]);
  });
});

describe("explore may compute but not write (run_analysis per call)", () => {
  it("offers run_analysis and refuses only its writing calls", () => {
    expect(exploreCallReadOnly("run_analysis", JSON.stringify({ code: "df.sum()" }))).toBe(true);
    expect(
      exploreCallReadOnly(
        "run_analysis",
        JSON.stringify({ code: "result=1", output_file: "artifacts/x.json" })
      )
    ).toBe(false);
    expect(
      exploreCallReadOnly(
        "run_analysis",
        JSON.stringify({ code: "plt.savefig(os.path.join(PLOT_DIR, 'a.png'))" })
      )
    ).toBe(false);
    const offered = filterToolsForRole(
      [{ name: "run_analysis" }, { name: "create_document" }] as never,
      "explore"
    ).map((t) => t.name);
    expect(offered).toEqual(["run_analysis"]);
  });
});

describe("explore offers only what is declared read-only", () => {
  it("withholds tools that have no effect row and no read-only declaration", () => {
    const names = filterToolsForRole(
      [
        "shell_stdin",
        "update_project_instructions",
        "send_session_message",
        "synthesize_skill",
        "enable_mcp_server",
        "call_mcp_tool"
      ].map(tool),
      "explore"
    ).map((t) => t.name);
    expect(names).toEqual([]);
  });

  it("offers the MCP discovery search but not the call that runs a found tool", () => {
    const names = filterToolsForRole(
      ["search_mcp_tools", "call_mcp_tool"].map(tool),
      "explore"
    ).map((t) => t.name);
    expect(names).toEqual(["search_mcp_tools"]);
  });

  it("every builtin it offers is a declared read-only builtin or a per-call selector row", () => {
    const offered = filterToolsForRole([...READ_ONLY_BUILTIN_TOOLS].map(tool), "explore");
    expect(offered.map((t) => t.name).sort()).toEqual(
      [...OBSERVE_ONLY_BUILTIN_TOOLS]
        .filter((n) => !["spawn_subagent", "subagent_task"].includes(n))
        .sort()
    );
  });

  it("every tool an explore agent is offered passes its call-time check", () => {
    const candidates = [
      ...READ_ONLY_BUILTIN_TOOLS,
      ...Object.keys(TOOL_EFFECTS),
      "shell_exec",
      "workspace_verify_project"
    ];
    const offered = filterToolsForRole(candidates.map(tool), "explore");
    expect(offered.length).toBeGreaterThan(0);
    // A per-call row (`resolveCall`) is judged on the call's arguments, not by name.
    for (const { name } of offered.filter((t) => !getToolEffects(t.name)?.resolveCall)) {
      expect(exploreCallReadOnly(name, "{}"), `${name} is offered but refused`).toBe(true);
    }
  });
});
