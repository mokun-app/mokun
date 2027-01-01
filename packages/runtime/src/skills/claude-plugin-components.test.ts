import { pluginMcpServerName } from "./plugin-mcp-name.js";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { loadSubAgentDefinitions } from "../agent/sub-agent/agent-definitions.js";
import { loadImportedClaudeHooks } from "../agent/hooks/hook-layers.js";
import { McpAutoOnboardingService } from "../mcp/auto-onboarding-service.js";
import {
  discoverClaudePluginComponents,
  substitutePluginRoot
} from "./claude-plugin-components.js";

function write(file: string, content: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content));
}

/** HOME with one installed + enabled plugin carrying an agent, hooks and an MCP server. */
function pluginHome(enabled = true) {
  const home = makeTempDirSync("mokun-plugin-parts-home-");
  const workspaceRoot = makeTempDirSync("mokun-plugin-parts-ws-");
  const installPath = path.join(home, ".claude", "plugins", "cache", "mp", "kit", "1.0.0");
  write(path.join(home, ".claude", "plugins", "installed_plugins.json"), {
    version: 2,
    plugins: { "kit@mp": [{ scope: "user", installPath }] }
  });
  write(path.join(home, ".claude", "settings.json"), { enabledPlugins: { "kit@mp": enabled } });
  write(
    path.join(installPath, "agents", "triage.md"),
    "---\nname: triage\ndescription: Sorts bug reports\ntools: Read\n---\nTriage carefully.\n"
  );
  write(path.join(installPath, "hooks", "hooks.json"), {
    hooks: {
      PostToolUse: [
        { matcher: "Edit", hooks: [{ type: "command", command: "${CLAUDE_PLUGIN_ROOT}/fmt.sh" }] }
      ]
    }
  });
  write(path.join(installPath, ".mcp.json"), {
    mcpServers: { db: { command: "${CLAUDE_PLUGIN_ROOT}/bin/db-server", args: ["--ro"] } }
  });
  return { home, workspaceRoot, installPath };
}

describe("Claude plugin components", () => {
  it("finds agents, hooks and MCP config of an enabled install only", () => {
    const { home, workspaceRoot, installPath } = pluginHome();
    const [plugin] = discoverClaudePluginComponents(home, workspaceRoot);
    expect(plugin?.agentsDir).toBe(path.join(installPath, "agents"));
    expect(plugin?.hooks?.sourcePath).toBe(path.join(installPath, "hooks", "hooks.json"));
    expect(JSON.stringify(plugin?.mcp?.config)).toContain(`${installPath}/bin/db-server`);

    const disabled = pluginHome(false);
    expect(discoverClaudePluginComponents(disabled.home, disabled.workspaceRoot)).toEqual([]);
  });

  it("substitutes the plugin root in nested strings and names servers per plugin", () => {
    expect(substitutePluginRoot({ a: ["${CLAUDE_PLUGIN_ROOT}/x"] }, "/p")).toEqual({ a: ["/p/x"] });
    expect(pluginMcpServerName("My Kit", "db_main")).toBe("my-kit-db-main");
  });

  it("feeds each component into the plane that owns its consent", async () => {
    const { home, workspaceRoot, installPath } = pluginHome();
    const configDir = makeTempDirSync("mokun-plugin-parts-cfg-");

    const agents = loadSubAgentDefinitions({ workspaceRoot, configDir, homeDir: home });
    expect(agents.map((a) => [a.name, a.source, a.agentType])).toEqual([
      ["triage", "claude-plugin", "explore"]
    ]);

    const imported = loadImportedClaudeHooks({ configDir, workspaceRoot, homeDir: home });
    const hook = imported.parts[0]?.config.hooks?.PostToolUse?.[0]?.hooks[0];
    expect(imported.parts.map(({ path: file }) => file)).toEqual([
      path.join(installPath, "hooks", "hooks.json")
    ]);
    expect(hook?.env).toEqual({ CLAUDE_PLUGIN_ROOT: path.resolve(installPath) });

    const mokunDir = path.join(workspaceRoot, ".mokun");
    const service = new McpAutoOnboardingService({
      globalConfigPath: path.join(configDir, "mcp.json"),
      projectConfigPath: path.join(mokunDir, "mcp.json"),
      dropInDirectoryPath: path.join(mokunDir, "mcp.d"),
      effectiveConfigPath: path.join(mokunDir, "mcp.effective.json"),
      configDir,
      workspaceRoot,
      homeDir: home
    });
    const result = await service.build();
    expect(result.effective.servers).toHaveLength(0);
    expect(result.pendingServers?.map((p) => p.server.name)).toEqual(["kit-db"]);
  });
});
