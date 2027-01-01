/**
 * Claude Code plugins Mokun installed itself (from a GitHub URL, without
 * Claude Code): `<configDir>/plugins/<namespace>/<name>/` plus one install
 * registry, `<configDir>/plugins/installed.json`, carrying provenance
 * (source URL, resolved ref, commit, content digest).
 *
 * These installs join `resolveEnabledClaudePlugins` as `<name>@mokun` — the
 * same component routing and consent as Claude Code's own installs (skills,
 * commands, agents read-only; hooks behind imported-hooks approval; MCP as
 * pending servers). Claude Code's enabled copy of a same-named plugin wins.
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { getGlobalConfigDirFromEnv } from "@mokun/core";

import { writeFileAtomic } from "../utils/atomic-write.js";
import { isRecord } from "../utils/unknown-record.js";
import type { ClaudePluginInstall } from "./claude-plugin-skills.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

/** Marketplace part of a Mokun install's key (`<plugin>@mokun`). */
export const MOKUN_PLUGIN_MARKETPLACE = "mokun";
const REGISTRY_FILE = "installed.json";
const REGISTRY_VERSION = 1;

export interface MokunPluginSource {
  /** The URL the user pasted. */
  url: string;
  owner: string;
  repo: string;
  /** Resolved branch / tag / commit. */
  ref: string;
  /** Plugin directory inside the repository ("" = repo root). */
  dir: string;
  /** Commit the install was taken from, when git reported it. */
  commit?: string;
  /** The marketplace (its name or address) and the entry it was chosen from. */
  marketplace?: string;
  plugin?: string;
}

export interface MokunPluginRecord {
  name: string;
  namespace: string;
  installPath: string;
  version?: string;
  description?: string;
  source: MokunPluginSource;
  /** `sha256` hex of the installed tree (`computeSkillPackageDigest`). */
  digest: string;
  installedAt: string;
  /** The user allowed the hooks of exactly this installed content, in every project. */
  hooksAllowed?: boolean;
}

function configDirFor(homeDir: string): string {
  return getGlobalConfigDirFromEnv({ homeDir });
}

/** Root of Mokun-installed plugins for this home (`<configDir>/plugins`). */
export function mokunPluginsRoot(homeDir: string): string {
  return path.join(configDirFor(homeDir), "plugins");
}

export function mokunPluginRegistryFile(homeDir: string): string {
  return path.join(mokunPluginsRoot(homeDir), REGISTRY_FILE);
}

function toRecord(raw: unknown): MokunPluginRecord | null {
  if (!isRecord(raw) || !isRecord(raw["source"])) return null;
  const { name, namespace, installPath, digest, installedAt } = raw;
  const source = raw["source"];
  if (
    typeof name !== "string" ||
    typeof namespace !== "string" ||
    typeof installPath !== "string" ||
    typeof digest !== "string" ||
    typeof source["url"] !== "string"
  ) {
    return null;
  }
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  return {
    name,
    namespace,
    installPath,
    digest,
    installedAt: text(installedAt),
    ...(raw["hooksAllowed"] === true ? { hooksAllowed: true } : {}),
    ...(typeof raw["version"] === "string" ? { version: raw["version"] } : {}),
    ...(typeof raw["description"] === "string" ? { description: raw["description"] } : {}),
    source: {
      url: source["url"],
      owner: text(source["owner"]),
      repo: text(source["repo"]),
      ref: text(source["ref"]),
      dir: text(source["dir"]),
      ...(typeof source["commit"] === "string" ? { commit: source["commit"] } : {}),
      ...(typeof source["marketplace"] === "string" ? { marketplace: source["marketplace"] } : {}),
      ...(typeof source["plugin"] === "string" ? { plugin: source["plugin"] } : {})
    }
  };
}

/** Every recorded install; a missing or unreadable registry is empty. */
export function readMokunPluginRegistry(homeDir: string): MokunPluginRecord[] {
  const file = mokunPluginRegistryFile(homeDir);
  if (!existsSync(file)) return [];
  try {
    const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
    const list = isRecord(raw) && Array.isArray(raw["plugins"]) ? raw["plugins"] : [];
    return list.map(toRecord).filter((record): record is MokunPluginRecord => record !== null);
  } catch (error) {
    console.warn(`[plugins] ignoring unreadable ${file}: ${unknownErrorMessage(error)}`);
    return [];
  }
}

export function writeMokunPluginRegistry(
  homeDir: string,
  records: readonly MokunPluginRecord[]
): void {
  writeFileAtomic(
    mokunPluginRegistryFile(homeDir),
    `${JSON.stringify({ version: REGISTRY_VERSION, plugins: records }, null, 2)}\n`
  );
}

/**
 * Mokun's installs as `ClaudePluginInstall`s (user scope, `<name>@mokun`).
 * Only installs inside the plugins root whose folder still exists count.
 */
export function mokunPluginInstalls(homeDir: string): ClaudePluginInstall[] {
  const root = path.resolve(mokunPluginsRoot(homeDir));
  return readMokunPluginRegistry(homeDir).flatMap((record) => {
    const installPath = path.resolve(record.installPath);
    if (!installPath.startsWith(root + path.sep) || !existsSync(installPath)) return [];
    return [
      {
        key: `${record.name}@${MOKUN_PLUGIN_MARKETPLACE}`,
        pluginName: record.name,
        marketplace: MOKUN_PLUGIN_MARKETPLACE,
        installPath,
        scope: "user" as const,
        projectPath: undefined,
        contentDigest: record.digest,
        ...(record.hooksAllowed ? { hooksAllowed: true } : {})
      }
    ];
  });
}
