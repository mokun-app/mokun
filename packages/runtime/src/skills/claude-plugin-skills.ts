/**
 * Claude Code plugin skills — only what the user actually installed and enabled.
 *
 * `~/.claude/plugins` holds two very different trees: `marketplaces/<mp>/…` are
 * full clones of plugin CATALOGS (everything a marketplace offers), and
 * `cache/<mp>/<plugin>/<version>/` holds installed versions, possibly several.
 * Walking that folder recursively turned every catalog entry into a live skill.
 *
 * Claude Code's own record of what is installed is `installed_plugins.json`;
 * `enabledPlugins` in settings (`"<plugin>@<marketplace>": true` once installed
 * and enabled, `false` when disabled) says which installs are on. This module
 * reads both and fails closed: a missing or unreadable file, or an install whose
 * effective `enabledPlugins` value is not exactly `true`, means no plugin skills.
 * Plugins Mokun installed itself from a GitHub URL join as `<name>@mokun`
 * (`mokun-plugin-registry.ts`).
 */

import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { mokunPluginInstalls, mokunPluginRegistryFile } from "./mokun-plugin-registry.js";
import { findSkillRootDirs, SKILL_FILE } from "./skill-discovery-walk.js";
import { normalizeSkillIdSegment } from "../utils/skill-identity.js";
import { isRecord } from "../utils/unknown-record.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export type ClaudePluginScope = "user" | "project" | "local";

export interface ClaudePluginInstall {
  /** `<plugin>@<marketplace>` — the key Claude Code uses in settings. */
  key: string;
  pluginName: string;
  /** Marketplace part of `key` ("" for a key without one). */
  marketplace: string;
  installPath: string;
  scope: ClaudePluginScope;
  projectPath: string | undefined;
  /** Digest of the installed files, for installs Mokun made itself. */
  contentDigest?: string;
  /** The user allowed this plugin's hooks when installing it (Mokun installs only). */
  hooksAllowed?: boolean;
}

/** One skill root inside an enabled plugin install. */
export interface ClaudePluginSkillRoot {
  skillDir: string;
  pluginName: string;
  /**
   * Set only when another enabled install shares `pluginName` (same plugin from
   * two marketplaces): ids become `<plugin>@<marketplace>:<skill>` for both, so
   * neither is dropped as a duplicate id.
   */
  pluginMarketplace?: string | undefined;
  /** Plugin install root — what `${CLAUDE_PLUGIN_ROOT}` means for this skill. */
  pluginRoot: string;
  scope: ClaudePluginScope;
}

/** Plugin skill dirs sit directly under `skills/`; allow one category level. */
const PLUGIN_SKILLS_DEPTH = 2;

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf-8"));
  } catch (error) {
    noteSuppressedError("claude-plugin-skills.readJson", error, "probe");
    return undefined;
  }
}

function samePath(a: string, b: string): boolean {
  const canon = (p: string) => {
    try {
      return realpathSync(p);
    } catch {
      return path.resolve(p);
    }
  };
  return canon(a) === canon(b);
}

function toInstall(key: string, raw: unknown): ClaudePluginInstall | null {
  if (!isRecord(raw) || typeof raw["installPath"] !== "string" || !raw["installPath"]) return null;
  const at = key.lastIndexOf("@");
  const pluginName = (at > 0 ? key.slice(0, at) : key).trim();
  if (!pluginName) return null;
  const scope = raw["scope"];
  return {
    key,
    pluginName,
    marketplace: at > 0 ? key.slice(at + 1).trim() : "",
    installPath: raw["installPath"],
    scope: scope === "project" || scope === "local" ? scope : "user",
    projectPath: typeof raw["projectPath"] === "string" ? raw["projectPath"] : undefined
  };
}

/**
 * Parse `installed_plugins.json`. v2: `{ version: 2, plugins: { key: [entry…] } }`;
 * v1: `{ plugins: { key: entry } }` or a bare `{ key: entry }` map.
 */
export function parseInstalledClaudePlugins(raw: unknown): ClaudePluginInstall[] {
  if (!isRecord(raw)) return [];
  const map = isRecord(raw["plugins"]) ? raw["plugins"] : raw;
  const out: ClaudePluginInstall[] = [];
  for (const [key, value] of Object.entries(map)) {
    if (!key.includes("@")) continue;
    for (const entry of Array.isArray(value) ? value : [value]) {
      const install = toInstall(key, entry);
      if (install) out.push(install);
    }
  }
  return out;
}

function installedPluginsFile(homeDir: string): string {
  return path.join(homeDir, ".claude", "plugins", "installed_plugins.json");
}

/** Settings files carrying `enabledPlugins`, lowest precedence first: user < project < local. */
function enabledPluginSettingsFiles(homeDir: string, projectDir: string | undefined): string[] {
  const files = [path.join(homeDir, ".claude", "settings.json")];
  if (projectDir) {
    files.push(
      path.join(projectDir, ".claude", "settings.json"),
      path.join(projectDir, ".claude", "settings.local.json")
    );
  }
  return files;
}

/**
 * Every file whose contents decide which plugin skills load — the GUI watches
 * these so enabling/installing a plugin in Claude Code refreshes live.
 */
export function claudePluginConfigFiles(homeDir: string, projectDir: string | undefined): string[] {
  return [
    installedPluginsFile(homeDir),
    ...enabledPluginSettingsFiles(homeDir, projectDir),
    mokunPluginRegistryFile(homeDir)
  ];
}

/** Effective `enabledPlugins` values; later files (project, then local) override earlier ones. */
export function readEnabledPluginOverrides(
  homeDir: string,
  projectDir: string | undefined
): Map<string, boolean> {
  const out = new Map<string, boolean>();
  for (const file of enabledPluginSettingsFiles(homeDir, projectDir)) {
    const settings = readJson(file);
    if (!isRecord(settings)) continue;
    const enabled = settings["enabledPlugins"];
    if (Array.isArray(enabled)) {
      for (const key of enabled) if (typeof key === "string") out.set(key, true);
    } else if (isRecord(enabled)) {
      for (const [key, value] of Object.entries(enabled)) {
        if (typeof value === "boolean") out.set(key, value);
      }
    }
  }
  return out;
}

/** Shadowed Mokun installs already logged (discovery runs often). */
const warnedShadowed = new Set<string>();

/** Claude Code's scope precedence: local over project over user. */
const SCOPE_RANK: Readonly<Record<ClaudePluginScope, number>> = { user: 0, project: 1, local: 2 };

/**
 * The skill-id namespace an install produces (`<plugin>@<marketplace>`, both
 * through the id normalizer): installs with one identity would mint the same
 * skill ids, so only one of them may load.
 */
function installIdentity(install: ClaudePluginInstall): string {
  const plugin = normalizeSkillIdSegment(install.pluginName);
  return install.marketplace ? `${plugin}@${normalizeSkillIdSegment(install.marketplace)}` : plugin;
}

/** Whether `next` replaces `prev` for one identity: higher scope, then the smaller raw key. */
function outranks(next: ClaudePluginInstall, prev: ClaudePluginInstall): boolean {
  const byScope = SCOPE_RANK[next.scope] - SCOPE_RANK[prev.scope];
  if (byScope !== 0) return byScope > 0;
  return next.key < prev.key;
}

/**
 * Installs that apply to this workspace and are enabled (`enabledPlugins` exactly `true`).
 * One install per identity — the plugin key, normalized the way skill ids are
 * (`My Plugin@mp` and `my-plugin@mp` are one identity): the highest scope for
 * this workspace wins (local > project > user), so several cached versions or
 * scopes never all load; between installs of one scope the lexicographically
 * smaller raw key wins. A different key losing that way is logged, never
 * silently shadowed at discovery.
 */
export function resolveEnabledClaudePlugins(
  homeDir: string,
  projectDir: string | undefined
): ClaudePluginInstall[] {
  const installs = parseInstalledClaudePlugins(readJson(installedPluginsFile(homeDir)));
  const chosen =
    installs.length > 0 ? resolveClaudeCodeInstalls(installs, homeDir, projectDir) : [];
  // Plugins Mokun installed itself (`mokun-plugin-registry.ts`): Claude Code's
  // enabled copy of a same-named plugin wins, so one plugin never loads twice
  // (its hooks would run twice, its MCP servers clash).
  const claudeNames = new Set(chosen.map((install) => normalizeSkillIdSegment(install.pluginName)));
  for (const install of mokunPluginInstalls(homeDir)) {
    if (claudeNames.has(normalizeSkillIdSegment(install.pluginName))) {
      if (!warnedShadowed.has(install.installPath)) {
        warnedShadowed.add(install.installPath);
        console.warn(
          `[skills] Mokun-installed plugin "${install.key}" is shadowed by Claude Code's enabled copy of "${install.pluginName}"`
        );
      }
      continue;
    }
    chosen.push(install);
  }
  return chosen;
}

function resolveClaudeCodeInstalls(
  installs: ClaudePluginInstall[],
  homeDir: string,
  projectDir: string | undefined
): ClaudePluginInstall[] {
  const overrides = readEnabledPluginOverrides(homeDir, projectDir);

  const chosen = new Map<string, ClaudePluginInstall>();
  for (const install of installs) {
    // Claude Code records every enabled install explicitly; no key means not enabled.
    if (overrides.get(install.key) !== true) continue;
    if (install.scope !== "user") {
      if (!projectDir || !install.projectPath || !samePath(install.projectPath, projectDir)) {
        continue;
      }
    }
    // A missing install path never shadows an installed one.
    if (!existsSync(install.installPath)) continue;
    const identity = installIdentity(install);
    const prev = chosen.get(identity);
    if (prev && prev.key !== install.key) {
      const [kept, dropped] = outranks(install, prev) ? [install, prev] : [prev, install];
      console.warn(
        `[skills] Claude plugins "${kept.key}" (${kept.scope}) and "${dropped.key}" (${dropped.scope}) would mint the same skill ids; loading only "${kept.key}"`
      );
    }
    if (!prev || outranks(install, prev)) chosen.set(identity, install);
  }
  return [...chosen.values()];
}

/** Extra skill dirs a plugin manifest declares (`skills: "./x"` or `[…]`), inside the plugin. */
function manifestSkillDirs(installPath: string): string[] {
  const manifest = readJson(path.join(installPath, ".claude-plugin", "plugin.json"));
  if (!isRecord(manifest)) return [];
  const raw = manifest["skills"];
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : [];
  const root = path.resolve(installPath);
  return list
    .filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "")
    .map((entry) => path.resolve(root, entry))
    .filter((dir) => dir === root || dir.startsWith(root + path.sep));
}

/** Skill directories inside one plugin root (root SKILL.md, `skills/`, manifest `skills`). */
export function claudePluginSkillDirs(root: string): string[] {
  const dirs = new Set<string>();
  if (existsSync(path.join(root, SKILL_FILE))) dirs.add(root);
  for (const base of [path.join(root, "skills"), ...manifestSkillDirs(root)]) {
    if (base === path.resolve(root)) continue;
    for (const dir of findSkillRootDirs(base, PLUGIN_SKILLS_DEPTH)) dirs.add(dir);
  }
  return [...dirs];
}

/** Skill roots of every enabled plugin install for this workspace. */
export function discoverClaudePluginSkillRoots(
  homeDir: string,
  projectDir: string | undefined
): ClaudePluginSkillRoot[] {
  const out: ClaudePluginSkillRoot[] = [];
  const installs = resolveEnabledClaudePlugins(homeDir, projectDir);
  // Count on the id segment skill ids are built from (`skill-identity.ts`):
  // "My Plugin" and "my-plugin" produce the same ids, so they share a name.
  const installsPerSegment = new Map<string, number>();
  for (const install of installs) {
    const segment = normalizeSkillIdSegment(install.pluginName);
    installsPerSegment.set(segment, (installsPerSegment.get(segment) ?? 0) + 1);
  }
  for (const install of installs) {
    const root = install.installPath;
    const shared = (installsPerSegment.get(normalizeSkillIdSegment(install.pluginName)) ?? 0) > 1;
    for (const skillDir of claudePluginSkillDirs(root)) {
      out.push({
        skillDir,
        pluginName: install.pluginName,
        ...(shared && install.marketplace ? { pluginMarketplace: install.marketplace } : {}),
        pluginRoot: root,
        scope: install.scope
      });
    }
  }
  return out;
}
