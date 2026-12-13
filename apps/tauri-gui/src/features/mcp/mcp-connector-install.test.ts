import { describe, expect, it } from "vitest";
import {
  connectorHttpUrl,
  customServerNames,
  isConnectorInstalled,
  normalizeMcpUrl
} from "./mcp-connector-install.js";

const githubJson = JSON.stringify({
  mcpServers: { github: { transport: "http", url: "https://api.githubcopilot.com/mcp/" } }
});

describe("mcp-connector-install", () => {
  it("normalizes trailing slash and case", () => {
    expect(normalizeMcpUrl(" https://Example.com/MCP/ ")).toBe("https://example.com/mcp");
  });

  it("extracts the first HTTP URL from connector JSON", () => {
    expect(connectorHttpUrl(githubJson)).toBe("https://api.githubcopilot.com/mcp/");
  });

  it("matches installed connectors by name and URL", () => {
    const connector = { name: "github", json: githubJson };
    expect(
      isConnectorInstalled(connector, [
        { name: "github", url: "https://api.githubcopilot.com/mcp" }
      ])
    ).toBe(true);
    expect(
      isConnectorInstalled(connector, [{ name: "github", url: "https://other.example/mcp" }])
    ).toBe(false);
    expect(isConnectorInstalled(connector, [{ name: "linear" }])).toBe(false);
  });

  it("names only the servers added from a config", () => {
    const connector = { name: "github", json: githubJson };
    expect(
      customServerNames(
        [
          { name: "github", url: "https://api.githubcopilot.com/mcp", bundled: false },
          { name: "codegraph", bundled: true },
          { name: "notes-server", bundled: false }
        ],
        [connector]
      )
    ).toEqual(["notes-server"]);
  });
});
