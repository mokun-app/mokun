import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { parseSpawnSubAgentArgs } from "../../skills/sub-agent-tool-args.js";
import { createSubAgentToolDescriptors } from "../spawn-sub-agent-tool.js";
import { buildSubAgentInitialMessage } from "./sub-agent-prompt-builder.js";
import { prepareSubAgentTools } from "./sub-agent-tool-prep.js";
import {
  findSubAgentDefinition,
  loadAgentCatalog,
  loadSubAgentDefinitions,
  mapDefinitionTools
} from "./agent-definitions.js";
import { exploreCallReadOnly } from "./tool-utils.js";
import type { SubAgentConfig, ToolDescriptor } from "./types.js";

function agentFile(dir: string, file: string, frontmatter: string, body = "Do the job well.") {
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, file), `---\n${frontmatter}\n---\n${body}\n`);
}

function layout() {
  const workspaceRoot = makeTempDirSync("mokun-agents-ws-");
  const configDir = makeTempDirSync("mokun-agents-cfg-");
  const homeDir = makeTempDirSync("mokun-agents-home-");
  return { workspaceRoot, configDir, homeDir };
}

describe("sub-agent definitions", () => {
  it("loads project, user and imported Claude agents; the project wins a name clash", () => {
    const paths = layout();
    agentFile(
      path.join(paths.workspaceRoot, ".mokun", "agents"),
      "reviewer.md",
      "name: reviewer\ndescription: Reviews diffs\ntools: Read, Grep",
      "Review like a senior engineer."
    );
    agentFile(
      path.join(paths.workspaceRoot, ".claude", "agents"),
      "reviewer.md",
      "name: reviewer\ndescription: Claude copy"
    );
    agentFile(
      path.join(paths.homeDir, ".claude", "agents"),
      "fixer.md",
      "name: fixer\ndescription: Fixes failing tests\ntools: Bash, Edit, Read"
    );
    agentFile(path.join(paths.configDir, "agents"), "broken.md", "name: no description");
    agentFile(path.join(paths.configDir, "agents"), "explore.md", "name: explore\ndescription: x");

    const definitions = loadSubAgentDefinitions(paths);

    expect(definitions.map((d) => [d.name, d.source, d.agentType])).toEqual([
      ["reviewer", "project", "explore"],
      ["fixer", "claude-user", "general"]
    ]);
    expect(findSubAgentDefinition(definitions, "Reviewer")?.prompt).toBe(
      "Review like a senior engineer."
    );
  });

  it("classifies an agent as explore only when every tool is declared read-only", () => {
    const paths = layout();
    const dir = path.join(paths.workspaceRoot, ".mokun", "agents");
    agentFile(
      dir,
      "a.md",
      "name: instr\ndescription: x\ntools: workspace_read, update_project_instructions"
    );
    agentFile(dir, "c.md", "name: mcpenabler\ndescription: x\ntools: Read, enable_mcp_server");
    agentFile(dir, "d.md", "name: stdin\ndescription: x\ntools: Read, shell_stdin");
    agentFile(dir, "e.md", "name: unknown\ndescription: x\ntools: Read, some_future_tool");
    agentFile(dir, "f.md", "name: reader\ndescription: x\ntools: Read, Grep, shell_read");
    const types = Object.fromEntries(
      loadSubAgentDefinitions(paths).map((d) => [d.name, d.agentType])
    );
    expect(types).toEqual({
      instr: "general",
      mcpenabler: "general",
      // `shell_stdin` maps to the `shell_task` frontdoor: the agent explores,
      // and its stdin calls are refused per call (they run as commands).
      stdin: "explore",
      unknown: "general",
      reader: "explore"
    });
    expect(exploreCallReadOnly("shell_task", '{"action":"stdin","input":"rm -rf src"}')).toBe(
      false
    );
    expect(exploreCallReadOnly("shell_task", '{"action":"read"}')).toBe(true);
  });

  it("maps Claude and MCP tool names onto Mokun tools", () => {
    expect(mapDefinitionTools("Bash, mcp__github__create_issue")).toEqual([
      "shell_exec",
      "shell_start",
      "mcp_github_create_issue"
    ]);
    expect(mapDefinitionTools("mcp__issue_desk__list_open")).toEqual(["mcp_issue_desk_list_open"]);
    expect(mapDefinitionTools(["workspace_read"])).toEqual(["workspace_read"]);
    expect(mapDefinitionTools("*")).toBeUndefined();
    expect(mapDefinitionTools(undefined)).toBeUndefined();
  });

  it("reads agents in subfolders and the tools a file takes away", () => {
    const paths = layout();
    agentFile(
      path.join(paths.workspaceRoot, ".claude", "agents", "quality", "web"),
      "auditor.md",
      "name: auditor\ndescription: Audits pages\ndisallowedTools: Write, Edit, Bash(rm *)"
    );
    expect(loadSubAgentDefinitions(paths)).toMatchObject([
      { name: "auditor", disallowedTools: ["Write", "Edit", "Bash(rm *)"] }
    ]);
  });

  it("lists the agents in the spawn schema and accepts their names as agent_type", () => {
    const paths = layout();
    agentFile(
      path.join(paths.workspaceRoot, ".mokun", "agents"),
      "reviewer.md",
      "name: reviewer\ndescription: Reviews diffs\ntools: Read"
    );
    const definitions = loadSubAgentDefinitions(paths);
    const spawn = createSubAgentToolDescriptors(definitions)[0]!;
    const agentType = (spawn.parameters!.properties as Record<string, { enum: string[] }>)
      .agent_type!;
    expect(agentType.enum).toEqual(["explore", "general", "reviewer"]);
    expect(spawn.description).toContain("- reviewer: Reviews diffs");

    expect(createSubAgentToolDescriptors()[0]!.description).not.toContain("Project agents");

    const args = parseSpawnSubAgentArgs(JSON.stringify({ prompt: "look", agent_type: "reviewer" }));
    expect(args?.agentName).toBe("reviewer");
    expect(
      parseSpawnSubAgentArgs(JSON.stringify({ prompt: "x", agent_type: "explore" }))?.agentName
    ).toBeUndefined();
  });

  it("a declared tool list replaces the rerank and the instructions lead the brief", () => {
    const tool = (name: string): ToolDescriptor => ({ name, execute: async () => "" });
    const config: SubAgentConfig = {
      parentId: "p",
      goal: "review src/a.ts",
      contextFiles: [],
      agentType: "explore",
      parentTools: [tool("workspace_read"), tool("workspace_search"), tool("shell_exec")],
      gateway: {} as SubAgentConfig["gateway"],
      modelForRole: async () => ({}) as never,
      definition: { name: "reviewer", prompt: "Be strict.", tools: ["workspace_read"] }
    };
    expect([...prepareSubAgentTools(config).executableTools.keys()]).toEqual(["workspace_read"]);
    const brief = buildSubAgentInitialMessage(config);
    expect(brief.indexOf("## YOUR ROLE (reviewer)")).toBeLessThan(brief.indexOf("## TASK"));
    expect(brief).toContain("Be strict.");
  });

  it("catalog marks imported agents read-only and reports ignored files", () => {
    const paths = layout();
    agentFile(path.join(paths.configDir, "agents"), "mine.md", "name: mine\ndescription: x");
    agentFile(path.join(paths.configDir, "agents"), "bad.md", "name: bad");
    agentFile(
      path.join(paths.homeDir, ".claude", "agents"),
      "mine.md",
      "name: mine\ndescription: copy"
    );
    agentFile(
      path.join(paths.homeDir, ".claude", "agents"),
      "imp.md",
      "name: imp\ndescription: imported"
    );

    const catalog = loadAgentCatalog(paths);

    expect(catalog.agents.map((a) => [a.name, a.source, a.readOnly])).toEqual([
      ["mine", "user", false],
      ["imp", "claude-user", true]
    ]);
    expect(catalog.diagnostics.map((d) => path.basename(d.path))).toEqual(["bad.md", "mine.md"]);
  });
});
