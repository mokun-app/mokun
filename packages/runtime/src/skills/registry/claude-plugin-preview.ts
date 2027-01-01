/**
 * What a Claude Code plugin would add, read from a local copy BEFORE it is
 * installed: the same component readers discovery uses
 * (`claudePluginSkillDirs`, `readClaudePluginComponents`), so the preview
 * shows exactly what will load — plus the warnings the user confirms against
 * (hooks need approval, MCP servers wait for consent / sign-in, scripts).
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { isRecord, asScalarString } from "../../utils/unknown-record.js";
import { readClaudePluginComponents, pluginMcpServerName } from "../claude-plugin-components.js";
import { claudePluginSkillDirs, type ClaudePluginInstall } from "../claude-plugin-skills.js";
import { MOKUN_PLUGIN_MARKETPLACE } from "../mokun-plugin-registry.js";
import { parseFrontmatter } from "../frontmatter-parser.js";
import { reviewSkillPackage } from "./skill-install-review.js";
import type { SkillInstallReviewFinding } from "./types.js";
import { listMarkdownTree } from "../../utils/markdown-tree.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export const CLAUDE_PLUGIN_MANIFEST = path.join(".claude-plugin", "plugin.json");

export type ClaudePluginComponentKind = "skill" | "command" | "agent" | "hook" | "mcp";

export interface ClaudePluginComponentSummary {
  kind: ClaudePluginComponentKind;
  name: string;
  description?: string;
}

export interface ClaudePluginWarning {
  code:
    | "hooks_need_approval"
    | "mcp_needs_consent"
    | "mcp_needs_sign_in"
    | "scripts_present"
    | "dangerous_pattern"
    | "symlink_escape"
    | "shadowed_by_claude_code";
  message: string;
}

export interface ClaudePluginLocalPreview {
  name: string;
  description?: string;
  version?: string;
  components: ClaudePluginComponentSummary[];
  warnings: ClaudePluginWarning[];
  /** Static review of every file (scripts, dangerous patterns, symlinks). */
  findings: SkillInstallReviewFinding[];
}

const MAX_MANIFEST_SEARCH_DEPTH = 4; // @provenance cap
const SKIP_DIRS = new Set([".git", "node_modules"]);

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    noteSuppressedError("claude-plugin-preview.readJson", error, "probe");
    return undefined;
  }
}

/** Plugin roots (dirs holding `.claude-plugin/plugin.json`) under `root`, shallowest first. */
function findPluginRoots(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string, depth: number) => {
    if (existsSync(path.join(dir, CLAUDE_PLUGIN_MANIFEST))) out.push(dir);
    if (depth >= MAX_MANIFEST_SEARCH_DEPTH) return;
    let entries: import("node:fs").Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      noteSuppressedError("claude-plugin-preview.walk", error, "probe");
      return; // unreadable directory: nothing to search
    }
    for (const entry of entries) {
      if (entry.isDirectory() && !SKIP_DIRS.has(entry.name) && entry.name !== ".claude-plugin") {
        walk(path.join(dir, entry.name), depth + 1);
      }
    }
  };
  walk(root, 0);
  const depth = (dir: string) => path.relative(root, dir).split(path.sep).filter(Boolean).length;
  return out.sort((a, b) => depth(a) - depth(b) || a.localeCompare(b));
}

/**
 * The plugin root inside a fetched repository: `dir` itself when the URL named
 * one, else the shallowest manifest — several at that depth is ambiguous and
 * the user must name the directory.
 */
export function locateClaudePluginRoot(repoDir: string, namedDir: boolean): string {
  if (existsSync(path.join(repoDir, CLAUDE_PLUGIN_MANIFEST))) return repoDir;
  if (namedDir) {
    throw new Error("No .claude-plugin/plugin.json in that directory of the repository.");
  }
  const roots = findPluginRoots(repoDir);
  if (roots.length === 0) {
    throw new Error("No .claude-plugin/plugin.json found in this repository.");
  }
  const depth = (dir: string) => path.relative(repoDir, dir).split(path.sep).length;
  const shallow = roots.filter((dir) => depth(dir) === depth(roots[0]!));
  if (shallow.length > 1) {
    const listed = shallow.map((dir) => path.relative(repoDir, dir).split(path.sep).join("/"));
    throw new Error(
      `Several plugins in this repository (${listed.join(", ")}). Use a URL that names one, e.g. …/tree/<branch>/${listed[0]}.`
    );
  }
  return roots[0]!;
}

function markdownEntries(
  dir: string | undefined,
  kind: "command" | "agent"
): ClaudePluginComponentSummary[] {
  if (!dir) return [];
  let files: string[];
  try {
    files = listMarkdownTree(dir);
  } catch (error) {
    noteSuppressedError("claude-plugin-preview.markdownEntries", error, "probe");
    return []; // unreadable component folder: discovery would skip it too
  }
  return files.map((file) => {
    let meta: Record<string, unknown> = {};
    try {
      meta = parseFrontmatter(readFileSync(path.join(dir, file), "utf8")).meta;
    } catch {
      meta = {};
    }
    const name =
      kind === "agent" && typeof meta["name"] === "string"
        ? meta["name"]
        : path.basename(file, ".md");
    const description = typeof meta["description"] === "string" ? meta["description"] : undefined;
    return { kind, name, ...(description ? { description } : {}) };
  });
}

function hookCommandCount(config: unknown): number {
  const hooks = isRecord(config) && isRecord(config["hooks"]) ? config["hooks"] : {};
  let count = 0;
  for (const groups of Object.values(hooks)) {
    for (const group of Array.isArray(groups) ? groups : []) {
      if (isRecord(group) && Array.isArray(group["hooks"])) count += group["hooks"].length;
    }
  }
  return count;
}

function mcpServers(config: unknown): Array<[string, Record<string, unknown>]> {
  const record = isRecord(config) && isRecord(config["mcpServers"]) ? config["mcpServers"] : {};
  return Object.entries(record).filter((entry): entry is [string, Record<string, unknown>] =>
    isRecord(entry[1])
  );
}

function skillComponents(pluginRoot: string): ClaudePluginComponentSummary[] {
  const components: ClaudePluginComponentSummary[] = [];
  for (const skillDir of claudePluginSkillDirs(pluginRoot)) {
    let meta: Record<string, unknown> = {};
    try {
      meta = parseFrontmatter(readFileSync(path.join(skillDir, "SKILL.md"), "utf8")).meta;
    } catch {
      meta = {};
    }
    const skillName = typeof meta["name"] === "string" ? meta["name"] : path.basename(skillDir);
    const description = typeof meta["description"] === "string" ? meta["description"] : undefined;
    components.push({ kind: "skill", name: skillName, ...(description ? { description } : {}) });
  }
  return components;
}

/** Each declared server as a component, with what the user will be asked about it. */
function addMcpComponents(
  name: string,
  config: unknown,
  components: ClaudePluginComponentSummary[],
  warnings: ClaudePluginWarning[]
): void {
  for (const [serverName, server] of config ? mcpServers(config) : []) {
    const mokunName = pluginMcpServerName(name, serverName);
    const remote = typeof server["url"] === "string";
    components.push({
      kind: "mcp",
      name: mokunName,
      description: remote ? String(server["url"]) : asScalarString(server["command"])
    });
    warnings.push({
      code: "mcp_needs_consent",
      message: `MCP server "${mokunName}" waits as a pending server until you trust it.`
    });
    const hasAuthHeader =
      isRecord(server["headers"]) &&
      Object.keys(server["headers"]).some((key) => /authorization/i.test(key));
    if (remote && !hasAuthHeader) {
      warnings.push({
        code: "mcp_needs_sign_in",
        message: `MCP server "${mokunName}" is remote and may ask you to sign in.`
      });
    }
  }
}

/** Preview of the plugin at `pluginRoot` (a staged copy or an install). */
export function previewClaudePluginDir(pluginRoot: string): ClaudePluginLocalPreview {
  const manifest = readJson(path.join(pluginRoot, CLAUDE_PLUGIN_MANIFEST));
  if (!isRecord(manifest)) {
    throw new Error(".claude-plugin/plugin.json is missing or not valid JSON.");
  }
  const name = typeof manifest["name"] === "string" ? manifest["name"].trim() : "";
  if (!name) throw new Error(".claude-plugin/plugin.json has no plugin name.");
  const install: ClaudePluginInstall = {
    key: `${name}@${MOKUN_PLUGIN_MARKETPLACE}`,
    pluginName: name,
    marketplace: MOKUN_PLUGIN_MARKETPLACE,
    installPath: pluginRoot,
    scope: "user",
    projectPath: undefined
  };
  const parts = readClaudePluginComponents(install);
  const components = skillComponents(pluginRoot);
  components.push(...markdownEntries(parts.commandsDir, "command"));
  components.push(...markdownEntries(parts.agentsDir, "agent"));

  const warnings: ClaudePluginWarning[] = [];
  const hookCount = parts.hooks ? hookCommandCount(parts.hooks.config) : 0;
  if (hookCount > 0) {
    components.push({ kind: "hook", name: `${hookCount} hook command(s)` });
    warnings.push({
      code: "hooks_need_approval",
      message: `Declares ${hookCount} hook command(s). They run only after you approve the imported hooks in Settings → Hooks.`
    });
  }
  addMcpComponents(name, parts.mcp?.config, components, warnings);

  const review = reviewSkillPackage(pluginRoot);
  const scripts = review.findings.filter((finding) => finding.code === "script_file").length;
  if (scripts > 0 || review.hasScripts) {
    warnings.push({
      code: "scripts_present",
      message: `Contains ${scripts} script file(s) that hooks, commands or skills may run.`
    });
  }
  for (const finding of review.findings) {
    if (finding.code === "symlink_escape") {
      warnings.push({ code: "symlink_escape", message: finding.message });
    } else if (finding.severity === "danger") {
      warnings.push({ code: "dangerous_pattern", message: finding.message });
    }
  }
  const description =
    typeof manifest["description"] === "string" ? manifest["description"] : undefined;
  const version = typeof manifest["version"] === "string" ? manifest["version"] : undefined;
  return {
    name,
    ...(description ? { description } : {}),
    ...(version ? { version } : {}),
    components,
    warnings,
    findings: review.findings
  };
}
