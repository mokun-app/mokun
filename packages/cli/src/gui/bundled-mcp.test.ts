import { describe, expect, it } from "vitest";

import {
  BUNDLED_MCP_SERVERS,
  bundledMcpSeedConfig,
  isBundledMcpAvailableInSurface,
  isBundledMcpName,
  resolveBundledMcpLaunch
} from "./bundled-mcp.js";

describe("bundled-mcp", () => {
  it("registers wikipedia for all surfaces and context7 for code only", () => {
    expect(isBundledMcpName("wikipedia")).toBe(true);
    expect(isBundledMcpName("context7")).toBe(true);
    expect(isBundledMcpName("browser")).toBe(false);

    expect(isBundledMcpAvailableInSurface("wikipedia", "chat")).toBe(true);
    expect(isBundledMcpAvailableInSurface("wikipedia", "code")).toBe(true);
    expect(isBundledMcpAvailableInSurface("context7", "code")).toBe(true);
    expect(isBundledMcpAvailableInSurface("context7", "chat")).toBe(false);

    const wiki = BUNDLED_MCP_SERVERS.find((server) => server.name === "wikipedia");
    expect(wiki).toMatchObject({
      name: "wikipedia",
      displayCommand: "wikipedia-mcp",
      defaultEnabled: false
    });
    expect(bundledMcpSeedConfig(wiki!)).toMatchObject({
      name: "wikipedia",
      transport: "stdio",
      enabled: false,
      command: "wikipedia-mcp"
    });

    const context7 = BUNDLED_MCP_SERVERS.find((server) => server.name === "context7");
    expect(context7).toMatchObject({
      name: "context7",
      displayCommand: "context7-mcp",
      defaultEnabled: false,
      surfaces: ["code"]
    });
  });

  it("resolves stdio launches for wikipedia and context7", () => {
    for (const name of ["wikipedia", "context7"] as const) {
      const launch = resolveBundledMcpLaunch(name);
      expect(launch).not.toBeNull();
      expect(launch!.command.length).toBeGreaterThan(0);
      expect(
        launch!.command.includes(name) ||
          launch!.command.includes("context7") ||
          launch!.args?.some((arg) => arg.includes(name) || arg.includes("context7")) ||
          launch!.command.includes("node")
      ).toBe(true);
    }
  });
});
