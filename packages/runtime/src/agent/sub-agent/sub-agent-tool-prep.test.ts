import { describe, expect, it } from "vitest";

import { prepareSubAgentTools } from "./sub-agent-tool-prep.js";
import type { SubAgentConfig, ToolDescriptor } from "./types.js";

const tool = (name: string, extra: Partial<ToolDescriptor> = {}): ToolDescriptor => ({
  name,
  description: `${name} does something unrelated to recipes`,
  parameters: { type: "object", properties: {} },
  execute: async () => "",
  ...extra
});

function config(parentTools: ToolDescriptor[]): SubAgentConfig {
  return {
    parentId: "p",
    goal: "summarize the cooking recipes in docs/",
    contextFiles: [],
    agentType: "general",
    parentTools,
    gateway: {} as SubAgentConfig["gateway"],
    modelForRole: async () => ({}) as never
  };
}

describe("prepareSubAgentTools MCP pins", () => {
  // 40 filler MCP tools so the top-N rerank must drop most of them.
  const filler = Array.from({ length: 40 }, (_, i) => tool(`mcp_misc_tool_${i}`));

  it("keeps host-pinned MCP tools whatever the goal", () => {
    const pinned = tool("mcp_tracker_create_ticket", { pinned: true });
    const { executableTools } = prepareSubAgentTools(
      config([tool("workspace_read"), ...filler, pinned])
    );
    expect(executableTools.has("mcp_tracker_create_ticket")).toBe(true);
  });

  it("does not pin MCP tools by server name", () => {
    const browserLike = tool("mcp_playwright_browser_take_screenshot");
    const { executableTools } = prepareSubAgentTools(
      config([tool("workspace_read"), ...filler, browserLike])
    );
    expect(executableTools.has("mcp_playwright_browser_take_screenshot")).toBe(false);
  });
});

describe("prepareSubAgentTools executable set", () => {
  const parentTools = [
    tool("workspace_read"),
    tool("workspace_replace"),
    tool("shell_exec"),
    tool("mcp_tracker_create_ticket"),
    tool("spawn_subagent")
  ];

  it("keeps writers, unknown-effect MCP tools and sub-agent tools out of an explore agent", () => {
    const { toolDefinitions, executableTools } = prepareSubAgentTools({
      ...config(parentTools),
      agentType: "explore"
    });

    expect([...executableTools.keys()]).toEqual(["workspace_read"]);
    expect(toolDefinitions.map((definition) => definition.function.name)).toEqual([
      "workspace_read"
    ]);
  });

  it("restricts a named agent to its declared tools, minus what its role withholds", () => {
    const { executableTools } = prepareSubAgentTools({
      ...config(parentTools),
      agentType: "explore",
      definition: {
        name: "reviewer",
        prompt: "review",
        tools: ["workspace_read", "workspace_replace"]
      }
    });

    expect([...executableTools.keys()]).toEqual(["workspace_read"]);
  });

  it("withholds what the agent's file disallows, from the ranked and the declared set", () => {
    const offered = (definition: { tools?: string[]; disallowedTools: string[] }) => [
      ...prepareSubAgentTools({
        ...config(parentTools),
        definition: { name: "auditor", prompt: "audit", ...definition }
      }).executableTools.keys()
    ];

    expect(offered({ disallowedTools: ["Edit", "Write", "Bash"] }).sort()).toEqual([
      "mcp_tracker_create_ticket",
      "workspace_read"
    ]);
    expect(offered({ disallowedTools: ["mcp__tracker"] })).not.toContain(
      "mcp_tracker_create_ticket"
    );
    expect(offered({ tools: ["workspace_read", "shell_exec"], disallowedTools: ["Bash"] })).toEqual(
      ["workspace_read"]
    );
  });

  it("does not offer sub-agent tools to a general agent", () => {
    const { executableTools } = prepareSubAgentTools(config(parentTools));

    expect(executableTools.has("spawn_subagent")).toBe(false);
    expect(executableTools.has("workspace_replace")).toBe(true);
  });
});
