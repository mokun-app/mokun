import { describe, expect, it } from "vitest";
import {
  buildComposerMcpCatalog,
  composerMcpStatusLabel,
  displayMcpServerName,
  EMPTY_TOOL_DIAGNOSTICS,
  readToolDiagnostics
} from "./composer-tool-surface.js";

describe("composer-tool-surface", () => {
  it("reads MCP diagnostics", () => {
    const diagnostics = readToolDiagnostics({
      mcpConnectedServerNames: ["github"],
      mcpConfiguredServerNames: ["github", "linear"],
      mcpMissingServerNames: ["linear", 7],
      mcpServerCatalog: [{ serverId: "github", toolCount: 12, loaded: true }],
      mcpServers: [{ name: "github", toolCount: 12 }]
    });
    expect(diagnostics.mcpConnectedServerNames).toEqual(["github"]);
    expect(diagnostics.mcpMissingServerNames).toEqual(["linear"]);
    expect(diagnostics.mcpServerCatalog[0]?.toolCount).toBe(12);
  });

  it("builds the MCP catalog with connection status labels", () => {
    const entries = buildComposerMcpCatalog({
      configured: [
        { name: "github", enabled: true },
        { name: "disabled", enabled: false }
      ],
      diagnostics: {
        ...EMPTY_TOOL_DIAGNOSTICS,
        mcpConnectedServerNames: ["github"],
        mcpConfiguredServerNames: ["github"],
        mcpServerCatalog: [{ serverId: "github", toolCount: 3, loaded: true }]
      },
      pinnedServerIds: new Set(["github"])
    });
    expect(entries.map((entry) => entry.serverId)).toEqual(["github"]);
    expect(composerMcpStatusLabel(entries[0]!)).toBe("3 tools · connected");
    expect(displayMcpServerName("my-mcp_server")).toBe("My MCP Server");
  });
});
