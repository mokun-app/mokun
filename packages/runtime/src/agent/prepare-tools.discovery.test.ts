import { describe, expect, it } from "vitest";

import { prepareControllerTools } from "./prepare-tools.js";

function mcpTool(name: string) {
  return {
    name,
    description: name,
    parameters: { type: "object", properties: {} },
    execute: async () => ""
  };
}

describe("prepareControllerTools — discovery surface", () => {
  it("keeps discovery core when a task-enabled browser MCP dumps its full family", async () => {
    const playwright = Array.from({ length: 24 }, (_, i) =>
      mcpTool(`mcp_playwright_browser_op_${i}`)
    );
    const result = await prepareControllerTools({
      query: "Review the settings pages, fix bugs, verify in the browser, then update the plan",
      workspaceSummary: "sample-app",
      executeBuiltinTool: async () => "",
      taskEnabledMcpServers: new Set(["playwright"]),
      mcpTools: playwright,
      pinnedMcpToolNames: playwright.map((t) => t.name),
      resolveMcpUnavailableServers: () => []
    });

    // Code mode reaches knowledge search through the navigation frontdoor (D5).
    expect(result.exposedToolNames).toContain("workspace_navigate");
    expect(result.exposedToolNames).not.toContain("workspace_search_structural");
    const playwrightVisible = result.exposedToolNames.filter((n) => n.includes("playwright"));
    expect(playwrightVisible.length).toBe(24);
  });

  it("puts standing MCP pins on the wire without a family slot cap", async () => {
    const playwright = Array.from({ length: 24 }, (_, i) =>
      mcpTool(`mcp_playwright_browser_op_${i}`)
    );
    const result = await prepareControllerTools({
      query: "Review the settings pages in the browser",
      workspaceSummary: "sample-app",
      executeBuiltinTool: async () => "",
      taskEnabledMcpServers: new Set(),
      mcpTools: playwright,
      pinnedMcpToolNames: playwright.map((t) => t.name),
      resolveMcpUnavailableServers: () => []
    });

    const playwrightVisible = result.exposedToolNames.filter((n) => n.includes("playwright"));
    expect(playwrightVisible.length).toBe(24);
  });
});
