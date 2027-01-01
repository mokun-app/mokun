/**
 * A Claude Code marketplace file (`.claude-plugin/marketplace.json`) as Mokun
 * reads it: each entry with the GitHub address its plugin installs from.
 */

import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";

import { asScalarString, isRecord } from "../../utils/unknown-record.js";
import { trimTrailing } from "../../utils/char-trim.js";
import { isPathInsideRoot } from "../../utils/path-inside-root.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { claudePluginSkillDirs } from "../claude-plugin-skills.js";
import { CLAUDE_PLUGIN_MANIFEST } from "./claude-plugin-preview.js";
import { parseGitHubRepoSource } from "./github-repo-fetch.js";

export const CLAUDE_MARKETPLACE_FILE = path.join(".claude-plugin", "marketplace.json");

export interface MarketplacePlugin {
  name: string;
  displayName?: string;
  description?: string;
  category?: string;
  version?: string;
  /** Where the plugin installs from; absent when it is not on GitHub. */
  url?: string;
}

export interface MarketplaceCatalog {
  name: string;
  description?: string;
  owner?: string;
  plugins: MarketplacePlugin[];
}

/** The repository a catalog came from; its relative entries point into it. */
export interface MarketplaceRepo {
  owner: string;
  repo: string;
  /** Branch, tag or commit; "" = the default branch. */
  ref: string;
}

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;

/** Entry paths are POSIX; `./plugins/x` and `.` read as `plugins/x` and "". */
function repoDir(...parts: Array<string | undefined>): string {
  const dir = trimTrailing(path.posix.join(...parts.map((part) => part ?? "")), "/");
  return dir === "." ? "" : dir;
}

export function gitHubTreeUrl(repo: MarketplaceRepo, dir: string): string {
  const base = `https://github.com/${repo.owner}/${repo.repo}`;
  if (!repo.ref && !dir) return base;
  const segments = [...(repo.ref || "HEAD").split("/"), ...dir.split("/").filter(Boolean)];
  return `${base}/tree/${segments.map(encodeURIComponent).join("/")}`;
}

function entryUrl(
  source: unknown,
  pluginRoot: string | undefined,
  home: MarketplaceRepo | undefined
): string | undefined {
  if (typeof source === "string") {
    const dir = repoDir(source.startsWith(".") ? undefined : pluginRoot, source);
    return home && !dir.startsWith("..") ? gitHubTreeUrl(home, dir) : undefined;
  }
  if (!isRecord(source)) return undefined;
  const address = text(source["repo"]) ?? text(source["url"]);
  const repo = address ? parseGitHubRepoSource(address) : null;
  if (!repo) return undefined;
  const dir = repoDir(text(source["path"]));
  if (dir.startsWith("..")) return undefined;
  return gitHubTreeUrl(
    { owner: repo.owner, repo: repo.repo, ref: text(source["sha"]) ?? text(source["ref"]) ?? "" },
    dir
  );
}

function rawEntries(raw: Record<string, unknown>): Array<Record<string, unknown>> {
  return Array.isArray(raw["plugins"]) ? raw["plugins"].filter(isRecord) : [];
}

export function parseMarketplaceCatalog(
  raw: unknown,
  home: MarketplaceRepo | undefined
): MarketplaceCatalog | undefined {
  const name = isRecord(raw) ? text(raw["name"]) : undefined;
  if (!isRecord(raw) || !name) return undefined;
  const metadata = isRecord(raw["metadata"]) ? raw["metadata"] : {};
  const description = text(raw["description"]) ?? text(metadata["description"]);
  const owner = isRecord(raw["owner"]) ? text(raw["owner"]["name"]) : undefined;
  const plugins = rawEntries(raw).flatMap((entry): MarketplacePlugin[] => {
    const pluginName = text(entry["name"]);
    if (!pluginName) return [];
    const optional = {
      displayName: text(entry["displayName"]),
      description: text(entry["description"]),
      category: text(entry["category"]),
      version: text(entry["version"]),
      url: entryUrl(entry["source"], text(metadata["pluginRoot"]), home)
    };
    const known = Object.entries(optional).filter(([, value]) => value !== undefined);
    return [{ name: pluginName, ...Object.fromEntries(known) }];
  });
  return { name, ...(description ? { description } : {}), ...(owner ? { owner } : {}), plugins };
}

/** The raw marketplace file of a folder; undefined when it has none. */
export function readMarketplaceFile(folder: string): Record<string, unknown> | undefined {
  const file = path.join(folder, CLAUDE_MARKETPLACE_FILE);
  if (!existsSync(file)) return undefined;
  try {
    const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
    return isRecord(raw) ? raw : undefined;
  } catch (error) {
    noteSuppressedError("claude-marketplace-catalog.read", error, "probe");
    return undefined;
  }
}

export function marketplaceEntry(
  raw: Record<string, unknown>,
  plugin: string
): Record<string, unknown> | undefined {
  return rawEntries(raw).find((entry) => text(entry["name"]) === plugin);
}

const MANIFEST_FIELDS = [
  "name",
  "description",
  "version",
  "author",
  "skills",
  "hooks",
  "mcpServers"
] as const;

/**
 * A marketplace may describe a plugin whose folder has no manifest. Its entry
 * then is the manifest, and a skill list in it is the whole list: several
 * entries can share one folder, each with its own skills.
 */
export function completePluginFolder(pluginRoot: string, entry: Record<string, unknown>): void {
  const manifestFile = path.join(pluginRoot, CLAUDE_PLUGIN_MANIFEST);
  if (existsSync(manifestFile)) return;
  const listed = (Array.isArray(entry["skills"]) ? entry["skills"] : [entry["skills"]])
    .map((skill) => asScalarString(skill))
    .filter(Boolean)
    .map((skill) => path.resolve(pluginRoot, skill));
  if (listed.length > 0) {
    for (const skillDir of claudePluginSkillDirs(pluginRoot)) {
      if (skillDir === pluginRoot) continue;
      if (!listed.some((dir) => isPathInsideRoot(dir, skillDir))) {
        rmSync(skillDir, { recursive: true, force: true });
      }
    }
  }
  const manifest = MANIFEST_FIELDS.filter((field) => entry[field] !== undefined).map((field) => [
    field,
    entry[field]
  ]);
  mkdirSync(path.dirname(manifestFile), { recursive: true });
  writeFileSync(manifestFile, `${JSON.stringify(Object.fromEntries(manifest), null, 2)}\n`);
}
