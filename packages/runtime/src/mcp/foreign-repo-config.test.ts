import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { McpAutoOnboardingService } from "./auto-onboarding-service.js";
import { readForeignMcpConfigs } from "./foreign-repo-config.js";
import { readProjectMcpTrust, trustProjectMcpServer } from "./project-trust.js";

function project() {
  const root = makeTempDirSync("mokun-foreign-mcp-");
  const workspaceRoot = path.join(root, "repo");
  const configDir = path.join(root, "config");
  mkdirSync(workspaceRoot, { recursive: true });
  mkdirSync(configDir, { recursive: true });
  const write = (rel: string, body: unknown): void => {
    const file = path.join(workspaceRoot, ...rel.split("/"));
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(body));
  };
  const service = () =>
    new McpAutoOnboardingService({
      globalConfigPath: path.join(configDir, "mcp.json"),
      projectConfigPath: path.join(workspaceRoot, ".mokun", "mcp.json"),
      dropInDirectoryPath: path.join(workspaceRoot, ".mokun", "mcp.d"),
      effectiveConfigPath: path.join(workspaceRoot, ".mokun", "mcp.effective.json"),
      configDir,
      workspaceRoot
    });
  return { workspaceRoot, configDir, write, service };
}

const claudeFile = {
  mcpServers: {
    ledger: { command: "node", args: ["ledger.js"], env: { LEDGER_MODE: "demo" } },
    docs: { type: "http", url: "https://docs.example.test/mcp", headers: { "X-Team": "a" } }
  }
};

const vscodeFile = {
  inputs: [{ id: "token", type: "promptString", description: "API token" }],
  servers: {
    reports: { type: "stdio", command: "node", args: ["reports.js"] },
    secured: {
      type: "http",
      url: "https://secured.example.test/mcp",
      headers: { Authorization: "Bearer ${input:token}" }
    }
  }
};

describe("repo MCP files of other tools", () => {
  it("parses the Claude Code, Cursor and VS Code formats", () => {
    const { workspaceRoot, write } = project();
    write(".mcp.json", claudeFile);
    write(".cursor/mcp.json", {
      mcpServers: { palette: { command: "npx", args: ["-y", "palette"] } }
    });
    write(".vscode/mcp.json", vscodeFile);

    const byFile = Object.fromEntries(
      readForeignMcpConfigs(workspaceRoot).map((file) => [
        file.relPath,
        file.servers.map((server) => `${server.name}:${server.transport}`)
      ])
    );
    expect(byFile).toEqual({
      ".mcp.json": ["ledger:stdio", "docs:streamable-http"],
      ".cursor/mcp.json": ["palette:stdio"],
      ".vscode/mcp.json": ["reports:stdio"]
    });
  });

  it("skips a VS Code server with an input placeholder and warns naming the file", async () => {
    const { workspaceRoot, write, service } = project();
    write(".vscode/mcp.json", vscodeFile);

    const result = await service().build();

    expect(readForeignMcpConfigs(workspaceRoot)[0]?.skipped.map((s) => s.serverName)).toEqual([
      "secured"
    ]);
    expect(result.issues).toEqual([
      expect.objectContaining({
        severity: "warning",
        serverName: "secured",
        filePath: path.join(workspaceRoot, ".vscode", "mcp.json")
      })
    ]);
    expect(result.pendingServers?.map((p) => p.server.name)).toEqual(["reports"]);
  });

  it("lets .mokun/mcp.json win a name clash and records the merge warning", async () => {
    const { workspaceRoot, write, service } = project();
    write(".mcp.json", { mcpServers: { ledger: { command: "node", args: ["theirs.js"] } } });
    write(".mokun/mcp.json", {
      schemaVersion: "1.0.0",
      servers: [
        {
          name: "ledger",
          transport: "stdio",
          enabled: true,
          timeoutMs: 30000,
          command: "node",
          args: ["ours.js"]
        }
      ]
    });

    const result = await service().build();

    expect(result.pendingServers).toHaveLength(1);
    expect(result.pendingServers?.[0]?.server.args).toEqual(["ours.js"]);
    expect(result.pendingServers?.[0]?.sourcePath).toBe(
      path.join(workspaceRoot, ".mokun", "mcp.json")
    );
  });

  it("ranks .mcp.json above .cursor and .vscode on a clash", async () => {
    const { write, service } = project();
    write(".vscode/mcp.json", { servers: { shared: { command: "node", args: ["vscode.js"] } } });
    write(".cursor/mcp.json", { mcpServers: { shared: { command: "node", args: ["cursor.js"] } } });
    write(".mcp.json", { mcpServers: { shared: { command: "node", args: ["claude.js"] } } });
    const result = await service().build();
    expect(result.pendingServers?.map((p) => p.server.args)).toEqual([["claude.js"]]);
  });

  it("keeps the servers pending until the user trusts exactly that launch", async () => {
    const { workspaceRoot, configDir, write, service } = project();
    write(".mcp.json", claudeFile);

    const before = await service().build();
    expect(before.effective.servers).toEqual([]);
    expect(before.pendingServers?.map((p) => p.server.name).sort()).toEqual(["docs", "ledger"]);
    expect(before.pendingServers?.[0]?.sourceKind).toBe("fragment");

    const ledger = before.pendingServers!.find((p) => p.server.name === "ledger")!.server;
    trustProjectMcpServer(configDir, workspaceRoot, {
      ...ledger,
      transport: "stdio"
    });
    expect(readProjectMcpTrust(configDir, workspaceRoot).trustedLaunches.size).toBe(1);

    const after = await service().build();
    expect(after.effective.servers.map((s) => s.name)).toEqual(["ledger"]);
    expect(after.pendingServers?.map((p) => p.server.name)).toEqual(["docs"]);
  });

  it("reports a file that is not JSON as unreadable without dropping the others", async () => {
    const { workspaceRoot, write, service } = project();
    writeFileSync(path.join(workspaceRoot, ".mcp.json"), "{ not json");
    write(".cursor/mcp.json", { mcpServers: { palette: { command: "npx" } } });
    const result = await service().build();
    expect(result.unreadable).toEqual([path.join(workspaceRoot, ".mcp.json")]);
    expect(result.pendingServers?.map((p) => p.server.name)).toEqual(["palette"]);
  });
});
