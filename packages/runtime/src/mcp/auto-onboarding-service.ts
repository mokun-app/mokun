import { pluginMcpServerName } from "../skills/plugin-mcp-name.js";
import { readdir } from "node:fs/promises";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { writeEffectiveMcpConfig } from "./effective-config-writer.js";
import { FOREIGN_MCP_CONFIG_FILES, readForeignMcpConfigs } from "./foreign-repo-config.js";
import { buildEffectiveMcpConfig } from "./merger.js";
import { applyProjectTrustGate, readProjectMcpTrust } from "./project-trust.js";
import type {
  McpBuildResult,
  McpSourceConfig,
  McpValidationIssue
} from "../contracts/mcp-types.js";
import { readAndValidateMcpFile, validateMcpConfigValue } from "./validator.js";
import { discoverClaudePluginComponents } from "../skills/claude-plugin-components.js";

export interface McpAutoOnboardingPaths {
  globalConfigPath: string;
  projectConfigPath: string;
  dropInDirectoryPath: string;
  effectiveConfigPath: string;
  /** Mokun config dir for trust-block persistence. */
  configDir?: string;
  /** Workspace root for per-workspace trust blocks. */
  workspaceRoot?: string;
  /** Home dir for enabled Claude plugins' MCP servers (tests point it at a temp dir). */
  homeDir?: string;
  /** The host's built-in server names — a repo server may not take one over. */
  reservedServerNames?: ReadonlySet<string>;
}

/** `<plugin>-<server>` names, so two plugins' `server` never collide with each other or the user's. */
function renamePluginServers(config: unknown, pluginName: string): unknown {
  if (typeof config !== "object" || config === null) return config;
  const record = config as Record<string, unknown>;
  const servers = record["mcpServers"];
  if (typeof servers !== "object" || servers === null || Array.isArray(servers)) return config;
  return {
    ...record,
    mcpServers: Object.fromEntries(
      Object.entries(servers as Record<string, unknown>).map(([name, server]) => [
        pluginMcpServerName(pluginName, name),
        server
      ])
    )
  };
}

export class McpAutoOnboardingService {
  private lastSources: McpSourceConfig[] = [];

  constructor(private readonly paths: McpAutoOnboardingPaths) {}

  async build(): Promise<McpBuildResult> {
    const issues: McpValidationIssue[] = [];
    const sources: McpSourceConfig[] = [];
    const unreadable: string[] = [];

    if (fs.existsSync(this.paths.globalConfigPath)) {
      const result = await readAndValidateMcpFile({
        kind: "global",
        filePath: this.paths.globalConfigPath,
        priority: 1,
        order: 0
      });
      issues.push(...result.issues);
      if (result.source) {
        sources.push(result.source);
      } else {
        unreadable.push(this.paths.globalConfigPath);
      }
    }

    if (fs.existsSync(this.paths.dropInDirectoryPath)) {
      const entries = await readdir(this.paths.dropInDirectoryPath);
      const files = entries
        .filter((entry) => entry.endsWith(".json"))
        .sort((a, b) => a.localeCompare(b));

      let order = 0;
      for (const fileName of files) {
        const filePath = path.join(this.paths.dropInDirectoryPath, fileName);
        const result = await readAndValidateMcpFile({
          kind: "fragment",
          filePath,
          priority: 2,
          order
        });
        issues.push(...result.issues);
        if (result.source) {
          sources.push(result.source);
        } else {
          unreadable.push(filePath);
        }
        order += 1;
      }
    }

    if (fs.existsSync(this.paths.projectConfigPath)) {
      const result = await readAndValidateMcpFile({
        kind: "project",
        filePath: this.paths.projectConfigPath,
        priority: 3,
        order: 9999
      });
      issues.push(...result.issues);
      if (result.source) {
        sources.push(result.source);
      } else {
        unreadable.push(this.paths.projectConfigPath);
      }
    }

    if (this.paths.configDir && this.paths.workspaceRoot) {
      this.addPluginSources(this.paths.workspaceRoot, sources, issues, unreadable);
    }

    if (this.paths.configDir && this.paths.workspaceRoot) {
      this.addForeignSources(this.paths.workspaceRoot, sources, issues, unreadable);
    }

    this.lastSources = sources;
    return {
      ...this.applyTrustGate(buildEffectiveMcpConfig({ sources, issues })),
      unreadable
    };
  }

  /**
   * MCP servers of enabled Claude plugins — only where the trust gate runs,
   * so each one waits as a pending server until the user trusts it.
   */
  private addPluginSources(
    workspaceRoot: string,
    sources: McpSourceConfig[],
    issues: McpValidationIssue[],
    unreadable: string[]
  ): void {
    let order = 10_000;
    for (const plugin of discoverClaudePluginComponents(
      this.paths.homeDir ?? os.homedir(),
      workspaceRoot
    )) {
      if (!plugin.mcp) continue;
      const result = validateMcpConfigValue(
        renamePluginServers(plugin.mcp.config, plugin.install.pluginName),
        { kind: "fragment", filePath: plugin.mcp.sourcePath, priority: 2, order: order++ }
      );
      issues.push(...result.issues);
      if (result.source) sources.push(result.source);
      else unreadable.push(plugin.mcp.sourcePath);
    }
  }

  /** Other tools' repo files rank below every `.mokun` source and wait for trust like them. */
  private addForeignSources(
    workspaceRoot: string,
    sources: McpSourceConfig[],
    issues: McpValidationIssue[],
    unreadable: string[]
  ): void {
    readForeignMcpConfigs(workspaceRoot).forEach((file, index) => {
      for (const skipped of file.skipped) {
        issues.push({
          severity: "warning",
          filePath: file.filePath,
          serverName: skipped.serverName,
          message: skipped.message
        });
      }
      if (file.error !== undefined) {
        issues.push({ severity: "error", filePath: file.filePath, message: file.error });
        unreadable.push(file.filePath);
        return;
      }
      const result = validateMcpConfigValue(
        { schemaVersion: "1.0.0", servers: file.servers },
        {
          kind: "fragment",
          filePath: file.filePath,
          priority: 2,
          order: index - FOREIGN_MCP_CONFIG_FILES.length
        }
      );
      issues.push(...result.issues);
      if (result.source) sources.push(result.source);
    });
  }

  private applyTrustGate(result: McpBuildResult): McpBuildResult {
    if (!this.paths.configDir || !this.paths.workspaceRoot) {
      return result;
    }
    const trust = readProjectMcpTrust(this.paths.configDir, this.paths.workspaceRoot);
    return applyProjectTrustGate(result, this.lastSources, {
      ...trust,
      workspaceRoot: this.paths.workspaceRoot,
      ...(this.paths.reservedServerNames ? { reservedNames: this.paths.reservedServerNames } : {})
    });
  }

  /** `mokun mcp build` only — the written file is informational and redacted. */
  async buildAndWrite(): Promise<McpBuildResult> {
    const result = await this.build();
    await writeEffectiveMcpConfig(this.paths.effectiveConfigPath, result.effective);
    return result;
  }
}
