import { describe, expect, it } from "vitest";

import { isCodegraphServer } from "./codegraph-server-identity.js";
import {
  connectedConfiguredMcpServerNames,
  mcpCounters,
  defaultPinnedMcpToolNames
} from "./mcp-connected-servers.js";

describe("connectedConfiguredMcpServerNames", () => {
  it("includes auto-attached codegraph-workspace when tools list successfully", () => {
    const tools = [
      {
        name: "mcp_codegraph-workspace_codegraph_explore",
        serverId: "codegraph-workspace",
        description: "explore",
        parameters: {},
        execute: async () => "{}"
      }
    ];
    const connected = connectedConfiguredMcpServerNames(tools, []);
    expect(connected).toEqual(["codegraph-workspace"]);
  });
});

const tool = (name: string, serverId: string) => ({
  name,
  serverId,
  description: "",
  parameters: {},
  execute: async () => "{}"
});

describe("defaultPinnedMcpToolNames", () => {
  it("pins every tool of a CodeGraph server by what the server is, not by tool name", () => {
    const tools = [
      tool("mcp_cg_search", "cg"),
      tool("mcp_codegraph-workspace_explore", "codegraph-workspace"),
      tool("mcp_notes_codegraph_notes", "notes")
    ];
    const servers = [
      { kind: "stdio" as const, name: "cg", command: "/opt/bin/codegraph" },
      { kind: "stdio" as const, name: "notes", command: "notes-mcp" }
    ];
    expect(defaultPinnedMcpToolNames(tools, servers)).toEqual([
      "mcp_cg_search",
      "mcp_codegraph-workspace_explore"
    ]);
  });
});

describe("isCodegraphServer", () => {
  it("knows the auto-attached id and the codegraph binary, not a lookalike name", () => {
    expect(isCodegraphServer({ kind: "stdio", name: "codegraph-workspace", command: "x" })).toBe(
      true
    );
    expect(
      isCodegraphServer({ kind: "stdio", name: "idx", command: "/usr/local/bin/codegraph" })
    ).toBe(true);
    expect(isCodegraphServer({ kind: "stdio", name: "my-codegraph-notes", command: "notes" })).toBe(
      false
    );
  });
});

describe("mcpCounters", () => {
  it("counts the user's servers and leaves the attached one out", () => {
    const surface = () => ({
      configured: ["tides", "charts", "buoys"],
      connected: ["tides", "charts", "codegraph-workspace"]
    });
    expect(mcpCounters({ surface, total: 4 })).toEqual({ mcpConnected: 2, mcpTotal: 4 });
    expect(mcpCounters(undefined)).toEqual({ mcpConnected: 0, mcpTotal: 0 });
  });
});
