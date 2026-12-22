/**
 * The non-skill parts of an enabled Claude Code plugin:
 * `agents/*.md`, hooks (`hooks/hooks.json` or the manifest's `hooks`),
 * and MCP servers (`.mcp.json` or the manifest's `mcpServers`). Only installs
 * `resolveEnabledClaudePlugins` reports are read — the same fail-closed rule
 * as plugin skills (Claude Code's enabled installs plus the plugins Mokun
 * installed from a GitHub URL, `mokun-plugin-registry.ts`). Every component lands in the plane that already owns its
 * consent: agents are read-only definitions, hooks join the imported-hooks
 * approval, MCP servers arrive as pending servers the user trusts one by one.
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { resolveEnabledClaudePlugins, type ClaudePluginInstall } from "./claude-plugin-skills.js";
import { isRecord } from "../utils/unknown-record.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { trimEnds } from "../utils/char-trim.js";

export interface ClaudePluginComponents {
  install: ClaudePluginInstall;
  /** `<installPath>/agents` when present. */
  agentsDir?: string;
  /** `<installPath>/commands` when present (slash commands, `agent/command-files.ts`). */
  commandsDir?: string;
  /** The plugin's hook config (`{ hooks: {...} }`), `${CLAUDE_PLUGIN_ROOT}` left for the runner env. */
  hooks?: { sourcePath: string; config: unknown };
  /** The plugin's MCP config with `${CLAUDE_PLUGIN_ROOT}` substituted. */
  mcp?: { sourcePath: string; config: unknown };
}

function readJson(filePath: string): unknown {
  if (!existsSync(filePath)) return undefined;
  try {
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch (error) {
    console.warn(`[plugins] ignoring unreadable ${filePath}: ${unknownErrorMessage(error)}`);
    return undefined;
  }
}

/** A manifest path entry stays inside the plugin. */
function insidePlugin(root: string, entry: string): string | undefined {
  const resolved = path.resolve(root, entry);
  return resolved === root || resolved.startsWith(root + path.sep) ? resolved : undefined;
}

/** Replace `${CLAUDE_PLUGIN_ROOT}` in every string of a JSON value. */
export function substitutePluginRoot(value: unknown, root: string): unknown {
  if (typeof value === "string") return value.split("${CLAUDE_PLUGIN_ROOT}").join(root);
  if (Array.isArray(value)) return value.map((item) => substitutePluginRoot(item, root));
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, substitutePluginRoot(item, root)])
    );
  }
  return value;
}

function pluginHooks(root: string, manifest: Record<string, unknown> | undefined) {
  const declared = manifest?.["hooks"];
  if (isRecord(declared)) {
    return {
      sourcePath: path.join(root, ".claude-plugin", "plugin.json"),
      config: { hooks: declared }
    };
  }
  const file =
    typeof declared === "string"
      ? insidePlugin(root, declared)
      : path.join(root, "hooks", "hooks.json");
  const config = file ? readJson(file) : undefined;
  return file && isRecord(config) ? { sourcePath: file, config } : undefined;
}

function pluginMcp(root: string, manifest: Record<string, unknown> | undefined) {
  const declared = manifest?.["mcpServers"];
  if (isRecord(declared)) {
    return {
      sourcePath: path.join(root, ".claude-plugin", "plugin.json"),
      config: substitutePluginRoot({ mcpServers: declared }, root)
    };
  }
  const file =
    typeof declared === "string" ? insidePlugin(root, declared) : path.join(root, ".mcp.json");
  const config = file ? readJson(file) : undefined;
  return file && isRecord(config)
    ? { sourcePath: file, config: substitutePluginRoot(config, root) }
    : undefined;
}

/**
 * The components of one plugin install — what discovery loads, and what the
 * install preview (`registry/claude-plugin-installer.ts`) shows before it lands.
 */
export function readClaudePluginComponents(install: ClaudePluginInstall): ClaudePluginComponents {
  const root = path.resolve(install.installPath);
  const rawManifest = readJson(path.join(root, ".claude-plugin", "plugin.json"));
  const manifest = isRecord(rawManifest) ? rawManifest : undefined;
  const agentsDir = path.join(root, "agents");
  const commandsDir = path.join(root, "commands");
  const hooks = pluginHooks(root, manifest);
  const mcp = pluginMcp(root, manifest);
  return {
    install,
    ...(existsSync(agentsDir) ? { agentsDir } : {}),
    ...(existsSync(commandsDir) ? { commandsDir } : {}),
    ...(hooks ? { hooks } : {}),
    ...(mcp ? { mcp } : {})
  };
}

export function discoverClaudePluginComponents(
  homeDir: string,
  projectDir: string | undefined
): ClaudePluginComponents[] {
  return resolveEnabledClaudePlugins(homeDir, projectDir).map(readClaudePluginComponents);
}

/** MCP server name a plugin's server gets in Mokun (`<plugin>-<server>`, id-safe). */
export function pluginMcpServerName(pluginName: string, serverName: string): string {
  const safe = (text: string) => trimEnds(text.toLowerCase().replace(/[^a-z0-9-]+/g, "-"), "-");
  return `${safe(pluginName)}-${safe(serverName)}`;
}
