import { describe, expect, it } from "vitest";

import { DEFAULT_TOOL_RISK_MAP } from "../agent/turn/tool-call/tool-risk-map.js";
import { BUILTIN_TOOLS } from "../tools/agent-tools.js";
import { TOOL_EFFECTS } from "../tools/tool-effects.js";
import {
  hookInvocationTools,
  toolCallHasCapability,
  toolsWithCapability
} from "./skill-tool-capabilities.js";
import { skillDeclaredToolMatches } from "./skill-tool-vocabulary-declared.js";

/**
 * Mutating builtins that deliberately belong to no fail-closed capability.
 * Each needs a reason; adding a tool here is a reviewed decision.
 */
const CAPABILITY_EXEMPT: Readonly<Record<string, string>> = {
  enable_mcp_server: "widens the tool surface; MCP tools are matched by name",
  synthesize_skill:
    "installs through the host skill owner outside the workspace; asks as medium risk",
  update_project_instructions:
    "writes the project's standing instructions in the host store, not a workspace file; asks as medium risk"
};

describe("fail-closed capabilities (disallowed-tools) derive from TOOL_EFFECTS", () => {
  it("covers every mutating builtin (registry effect or medium+ risk)", () => {
    const uncovered: string[] = [];
    for (const { function: fn } of BUILTIN_TOOLS) {
      const row = TOOL_EFFECTS[fn.name];
      const mutating =
        (row !== undefined &&
          (row.writesFiles ||
            row.shellWrites === true ||
            row.uncheckpointedMutation === true ||
            row.mutatesRepository === true ||
            row.resolveCall !== undefined)) ||
        (DEFAULT_TOOL_RISK_MAP[fn.name] ?? "low") !== "low";
      if (!mutating || CAPABILITY_EXEMPT[fn.name]) continue;
      if (!toolCallHasCapability(fn.name, "execute") && !toolCallHasCapability(fn.name, "write")) {
        uncovered.push(fn.name);
      }
    }
    expect(
      uncovered,
      "add a TOOL_EFFECTS row, an execution alias, or a reasoned exemption"
    ).toEqual([]);
  });

  it("keeps exemptions to real, still-mutating builtins", () => {
    const names = new Set(BUILTIN_TOOLS.map((tool) => tool.function.name));
    for (const name of Object.keys(CAPABILITY_EXEMPT)) expect(names.has(name), name).toBe(true);
  });

  it("puts every code-running path under Bash", () => {
    const execute = new Set(toolsWithCapability("execute"));
    for (const tool of [
      "shell_exec",
      "shell_start",
      "shell_stdin",
      "shell_task",
      "run_analysis",
      "workspace_bootstrap_stack",
      // commit, push and a PR create (`pr_review create`) run on the host.
      "git",
      "workspace_verify_project"
    ]) {
      expect(execute.has(tool), tool).toBe(true);
    }
    expect(execute.has("workspace_create")).toBe(false);
    expect(execute.has("workspace_read")).toBe(false);
  });

  /**
   * Builtins that start a helper subprocess yet run no project or model code.
   * Reviewed decisions (see `EXECUTION_ALIASES`); a tool that starts running
   * project code must move to `execute` instead.
   */
  const SUBPROCESS_NOT_EXECUTION: Readonly<Record<string, string>> = {
    workspace_browser_verify: "static server + page JS inside the browser sandbox",
    workspace_web_smoke: "`node --check` parses, never runs",
    scip_index_workspace: "bundled indexer compiles, never runs project code",
    workspace_package_security_check: "reads manifests and lockfiles only"
  };

  it("keeps the reviewed subprocess-but-not-execution builtins out of Bash", () => {
    const names = new Set(BUILTIN_TOOLS.map((tool) => tool.function.name));
    const execute = new Set(toolsWithCapability("execute"));
    for (const tool of Object.keys(SUBPROCESS_NOT_EXECUTION)) {
      expect(names.has(tool), tool).toBe(true);
      expect(execute.has(tool), tool).toBe(false);
    }
  });

  // [tool, capability, args, expected]
  const calls: Array<[string, "execute" | "write", Record<string, unknown>, boolean]> = [
    ["git", "execute", { action: "status" }, false],
    ["git", "execute", { action: "commit", message: "m" }, true],
    ["git", "write", { action: "commit", message: "m" }, false],
    ["git", "execute", { action: "pr_review", operation: "create" }, true],
    ["git", "execute", { action: "pr_review", operation: "checks" }, false],
    ["web_fetch", "write", { url: "https://x.test" }, false],
    ["web_fetch", "write", { mode: "collect", url: "https://x.test" }, true],
    ["shell_task", "execute", { action: "read", task_id: "t" }, false],
    ["shell_task", "execute", { action: "stdin", task_id: "t", input: "rm -rf x\n" }, true],
    ["workspace_bootstrap_stack", "execute", { action: "status" }, false],
    ["workspace_bootstrap_stack", "execute", { action: "bootstrap" }, true],
    ["run_analysis", "execute", { code: "print(1)" }, true],
    ["workspace_verify_project", "execute", { profile: "full" }, true],
    ["workspace_verify_project", "write", {}, false],
    ["create_artifact", "write", { title: "x" }, true]
  ];
  it.each(calls)("%s %s %j → %s", (tool, capability, args, expected) => {
    expect(toolCallHasCapability(tool, capability, args)).toBe(expected);
    expect(toolCallHasCapability(tool, capability, JSON.stringify(args))).toBe(expected);
  });

  it("judges the call when disallowed-tools matches, failing closed without args", () => {
    expect(skillDeclaredToolMatches("Bash", "git", { action: "status" })).toBe(false);
    expect(skillDeclaredToolMatches("Bash", "git")).toBe(true);
    expect(skillDeclaredToolMatches("Edit", "git", '{"action":"push"}')).toBe(false);
    expect(skillDeclaredToolMatches("Write", "web_fetch", { url: "https://x.test" })).toBe(false);
    expect(skillDeclaredToolMatches("Bash", "run_analysis", { code: "x" })).toBe(true);
    expect(skillDeclaredToolMatches("Bash", "workspace_verify_project", {})).toBe(true);
  });
});

describe("exact hook projection", () => {
  it("maps Bash / Write / Edit onto the same invocation only", () => {
    expect(hookInvocationTools("shell_exec", true)).toEqual(["shell_exec", "shell_start"]);
    expect(hookInvocationTools("workspace_create", true)).toEqual(["workspace_create"]);
    const edit = new Set(hookInvocationTools("workspace_replace", true));
    for (const tool of [
      "workspace_replace",
      "workspace_edit_anchored",
      "workspace_replace_symbol",
      "workspace_append"
    ]) {
      expect(edit.has(tool), tool).toBe(true);
    }
    for (const tool of [
      "workspace_create",
      "workspace_delete",
      "workspace_move",
      "workspace_revert",
      "workspace_bootstrap_stack",
      "create_artifact"
    ]) {
      expect(edit.has(tool), tool).toBe(false);
    }
    // A Mokun name is exactly itself.
    expect(hookInvocationTools("workspace_replace", false)).toEqual(["workspace_replace"]);
  });
});
