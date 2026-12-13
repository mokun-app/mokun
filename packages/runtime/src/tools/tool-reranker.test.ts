import { describe, expect, it } from "vitest";

import { rerankTools, type RankableTool } from "./tool-reranker.js";

function tool(name: string): RankableTool {
  return {
    name,
    description: `${name} test tool`,
    execute: async () => ""
  };
}

describe("rerankTools", () => {
  it("keeps memory and project knowledge tools even when pinned MCP tools exceed topN", () => {
    const tools = [
      tool("extract_memory"),
      tool("recall_memories"),
      tool("search_project_knowledge"),
      ...Array.from({ length: 40 }, (_, index) => tool(`mcp_tool_${index}`))
    ];
    const pinnedMcpTools = tools
      .map((candidate) => candidate.name)
      .filter((name) => name.startsWith("mcp_tool_"));

    const ranked = rerankTools("what did we discuss in this project before", tools, {
      topN: 10,
      extraAlwaysOn: pinnedMcpTools
    });
    const rankedNames = new Set(ranked.map((candidate) => candidate.name));

    expect(rankedNames.has("extract_memory")).toBe(true);
    expect(rankedNames.has("recall_memories")).toBe(true);
    expect(rankedNames.has("search_project_knowledge")).toBe(true);
  });

  it("lets callers replace the built-in always-on set", () => {
    const ranked = rerankTools(
      "status",
      [
        tool("workspace_read"),
        tool("web_search"),
        ...Array.from({ length: 20 }, (_, index) => tool(`misc_${index}`)),
        tool("workspace_replace"),
        tool("shell_exec")
      ],
      {
        topN: 3,
        alwaysOn: ["web_search"],
        extraAlwaysOn: ["workspace_read"]
      }
    );
    const rankedNames = ranked.map((candidate) => candidate.name);

    expect(rankedNames).toContain("web_search");
    expect(rankedNames).toContain("workspace_read");
    expect(rankedNames).not.toContain("workspace_replace");
    expect(rankedNames).not.toContain("shell_exec");
  });

  it("re-scores a hot-reloaded MCP tool when its schema changes under the same name", () => {
    const fillers = Array.from({ length: 20 }, (_, index) => tool(`misc_${index}`));
    const first = rerankTools(
      "alpha capability",
      [...fillers, { ...tool("mcp_same_tool"), description: "alpha capability" }],
      { topN: 1, alwaysOn: [] }
    );
    expect(first.map((candidate) => candidate.name)).toContain("mcp_same_tool");

    const reloaded = rerankTools(
      "zebra capability",
      [...fillers, { ...tool("mcp_same_tool"), description: "zebra capability" }],
      { topN: 1, alwaysOn: [] }
    );
    expect(reloaded.map((candidate) => candidate.name)).toContain("mcp_same_tool");
  });

  it.each([
    ["Café Übersicht", "cafe ubersicht"],
    ["Календарь встреч", "КАЛЕНДАРЬ встреч"],
    ["数据库 查询", "查询 数据库"],
    ["جدول المبيعات", "جدول المبيعات"]
  ])("ranks a tool by a query in any script (%s)", (description, query) => {
    const fillers = Array.from({ length: 20 }, (_, index) => tool(`misc_${index}`));
    const ranked = rerankTools(query, [...fillers, { ...tool("mcp_target"), description }], {
      topN: 1,
      alwaysOn: []
    });
    expect(ranked.map((candidate) => candidate.name)).toContain("mcp_target");
  });
});
