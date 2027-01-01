/**
 * Install a Claude Code plugin from a GitHub URL or a marketplace — without
 * Claude Code.
 *
 *   preview   fetch and read it in a temporary folder
 *             (`claude-plugin-stage.ts`); nothing is written
 *   install   fetch again, refuse when the digest differs from the previewed
 *             one (the repo moved since the user looked), copy into
 *             `<configDir>/plugins/<namespace>/<name>`, record provenance in
 *             the install registry (`mokun-plugin-registry.ts`)
 *   uninstall remove the folder and the registry record
 *
 * Installed plugins load through `resolveEnabledClaudePlugins` like Claude
 * Code's own: skills, commands and agents read-only; hooks only once allowed
 * (for every project at the install, or per project like any imported hook);
 * MCP servers as pending servers.
 */

import { cpSync, existsSync, readdirSync, renameSync, rmSync } from "node:fs";
import path from "node:path";

import { normalizeSkillIdSegment } from "../../utils/skill-identity.js";
import { resolveEnabledClaudePlugins } from "../claude-plugin-skills.js";
import {
  mokunPluginsRoot,
  readMokunPluginRegistry,
  writeMokunPluginRegistry,
  MOKUN_PLUGIN_MARKETPLACE,
  type MokunPluginRecord,
  type MokunPluginSource
} from "../mokun-plugin-registry.js";
import { claudePluginChanges, type ClaudePluginChanges } from "./claude-plugin-changes.js";
import type { MarketplaceOptions } from "./claude-marketplaces.js";
import {
  previewClaudePluginDir,
  readClaudePluginManifest,
  type ClaudePluginLocalPreview
} from "./claude-plugin-preview.js";
import {
  stageClaudePlugin,
  type ClaudePluginChoice,
  type ClaudePluginRequest,
  type StagedPlugin
} from "./claude-plugin-stage.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";

export interface ClaudePluginPreview extends ClaudePluginLocalPreview {
  source: MokunPluginSource;
  /** Tree digest the install must match (`expectedDigest`). */
  digest: string;
  installPath: string;
  /** Present when this plugin is already installed by Mokun. */
  existing?: {
    digest: string;
    installedAt: string;
    version?: string;
    sameSource: boolean;
    unchanged: boolean;
    hooksAllowed: boolean;
    /** What installing this version over it changes. */
    changes?: ClaudePluginChanges;
  };
}

export type ClaudePluginPreviewAnswer =
  { preview: ClaudePluginPreview } | { choice: ClaudePluginChoice };

export interface ClaudePluginInstallResult {
  success: boolean;
  /** True when the same content was already installed (nothing written). */
  unchanged?: boolean;
  plugin?: MokunPluginRecord;
  error?: string;
}

export interface MokunPluginListEntry extends MokunPluginRecord {
  /** False when Claude Code's enabled copy of the same plugin wins. */
  active: boolean;
  hasHooks: boolean;
}

/** A plugin Claude Code installed and enabled; it loads in Mokun and is managed there. */
export interface ClaudeCodePluginListEntry {
  name: string;
  marketplace: string;
  version?: string;
}

function sameSource(a: MokunPluginSource, b: MokunPluginSource): boolean {
  return (
    a.owner.toLowerCase() === b.owner.toLowerCase() &&
    a.repo.toLowerCase() === b.repo.toLowerCase() &&
    a.dir === b.dir
  );
}

function existingRecord(homeDir: string, name: string): MokunPluginRecord | undefined {
  const segment = normalizeSkillIdSegment(name);
  return readMokunPluginRegistry(homeDir).find(
    (record) => normalizeSkillIdSegment(record.name) === segment
  );
}

function shadowedByClaudeCode(homeDir: string, name: string): boolean {
  const segment = normalizeSkillIdSegment(name);
  return resolveEnabledClaudePlugins(homeDir, undefined).some(
    (install) =>
      install.marketplace !== MOKUN_PLUGIN_MARKETPLACE &&
      normalizeSkillIdSegment(install.pluginName) === segment
  );
}

function describeExisting(
  existing: MokunPluginRecord,
  staged: StagedPlugin
): NonNullable<ClaudePluginPreview["existing"]> {
  const unchanged = existing.digest === staged.digest;
  const changes = unchanged
    ? undefined
    : claudePluginChanges(existing.installPath, staged.pluginRoot, staged.preview);
  return {
    digest: existing.digest,
    installedAt: existing.installedAt,
    ...(existing.version ? { version: existing.version } : {}),
    sameSource: sameSource(existing.source, staged.source),
    unchanged,
    hooksAllowed: existing.hooksAllowed === true,
    ...(changes ? { changes } : {})
  };
}

export async function previewClaudePlugin(
  request: ClaudePluginRequest,
  options: MarketplaceOptions
): Promise<ClaudePluginPreviewAnswer> {
  const found = await stageClaudePlugin(request, options);
  if ("choice" in found) return found;
  const { staged } = found;
  try {
    const existing = existingRecord(options.homeDir, staged.preview.name);
    const warnings = [...staged.preview.warnings];
    if (shadowedByClaudeCode(options.homeDir, staged.preview.name)) {
      warnings.push({
        code: "shadowed_by_claude_code",
        message: `Claude Code already has a plugin named "${staged.preview.name}" enabled — Mokun keeps using that copy while it stays enabled.`
      });
    }
    const preview: ClaudePluginPreview = {
      ...staged.preview,
      warnings,
      source: staged.source,
      digest: staged.digest,
      installPath: existing?.installPath ?? staged.installPath,
      ...(existing ? { existing: describeExisting(existing, staged) } : {})
    };
    return { preview };
  } finally {
    rmSync(staged.fetched.cleanupDir, { recursive: true, force: true });
  }
}

/** Copy into place via a sibling temp dir, so a failed copy never leaves half a plugin. */
function replaceDirectory(from: string, to: string): void {
  const temp = `${to}.installing-${process.pid}`;
  rmSync(temp, { recursive: true, force: true });
  cpSync(from, temp, {
    recursive: true,
    verbatimSymlinks: true,
    filter: (source) => path.basename(source) !== ".git"
  });
  rmSync(to, { recursive: true, force: true });
  renameSync(temp, to);
}

export interface ClaudePluginInstallInput extends ClaudePluginRequest {
  expectedDigest: string;
  /** The user allowed the hooks the preview showed, in every project. */
  allowHooks?: boolean;
}

export async function installClaudePlugin(
  input: ClaudePluginInstallInput,
  options: MarketplaceOptions
): Promise<ClaudePluginInstallResult> {
  let staged: StagedPlugin;
  try {
    const found = await stageClaudePlugin(input, options);
    if ("choice" in found) {
      return { success: false, error: "This address holds several plugins — choose one first." };
    }
    staged = found.staged;
  } catch (error) {
    return { success: false, error: unknownErrorMessage(error) };
  }
  try {
    if (staged.digest !== input.expectedDigest) {
      return {
        success: false,
        error: "The plugin changed since the preview — preview it again before installing."
      };
    }
    if (staged.preview.warnings.some((warning) => warning.code === "symlink_escape")) {
      return { success: false, error: "Refusing to install: the plugin links outside itself." };
    }
    const existing = existingRecord(options.homeDir, staged.preview.name);
    if (existing && !sameSource(existing.source, staged.source)) {
      return {
        success: false,
        error: `A plugin named "${existing.name}" is already installed from ${existing.source.url}. Uninstall it first.`
      };
    }
    if (existing && existing.digest === staged.digest && existsSync(existing.installPath)) {
      return { success: true, unchanged: true, plugin: existing };
    }
    const installPath = existing?.installPath ?? staged.installPath;
    replaceDirectory(staged.pluginRoot, installPath);
    const record: MokunPluginRecord = {
      name: staged.preview.name,
      namespace: staged.namespace,
      installPath,
      ...(staged.preview.version ? { version: staged.preview.version } : {}),
      ...(staged.preview.description ? { description: staged.preview.description } : {}),
      source: staged.source,
      digest: staged.digest,
      installedAt: new Date().toISOString(),
      ...(input.allowHooks && staged.preview.hooks.length > 0 ? { hooksAllowed: true } : {})
    };
    const others = readMokunPluginRegistry(options.homeDir).filter(
      (entry) => normalizeSkillIdSegment(entry.name) !== normalizeSkillIdSegment(record.name)
    );
    writeMokunPluginRegistry(options.homeDir, [...others, record]);
    return { success: true, plugin: record };
  } catch (error) {
    return { success: false, error: unknownErrorMessage(error) };
  } finally {
    rmSync(staged.fetched.cleanupDir, { recursive: true, force: true });
  }
}

/** The user switched an installed plugin's hooks on or off for every project. */
export function setMokunPluginHooks(
  homeDir: string,
  name: string,
  allowed: boolean
): { success: boolean; error?: string } {
  const record = existingRecord(homeDir, name);
  if (!record) return { success: false, error: `No Mokun-installed plugin named "${name}".` };
  const { hooksAllowed: _before, ...rest } = record;
  const next: MokunPluginRecord = allowed ? { ...rest, hooksAllowed: true } : rest;
  writeMokunPluginRegistry(
    homeDir,
    readMokunPluginRegistry(homeDir).map((entry) => (entry.name === record.name ? next : entry))
  );
  return { success: true };
}

export function listMokunPlugins(homeDir: string): MokunPluginListEntry[] {
  return readMokunPluginRegistry(homeDir).map((record) => ({
    ...record,
    active: existsSync(record.installPath) && !shadowedByClaudeCode(homeDir, record.name),
    hasHooks: installedHookCount(record.installPath) > 0
  }));
}

function installedHookCount(installPath: string): number {
  try {
    return previewClaudePluginDir(installPath).hooks.length;
  } catch (error) {
    noteSuppressedError("claude-plugin-installer.hooks", error, "probe");
    return 0;
  }
}

export function listClaudeCodePlugins(homeDir: string): ClaudeCodePluginListEntry[] {
  return resolveEnabledClaudePlugins(homeDir, undefined)
    .filter((install) => install.marketplace !== MOKUN_PLUGIN_MARKETPLACE)
    .map(({ pluginName, marketplace, installPath }) => {
      let version: string | undefined;
      try {
        ({ version } = readClaudePluginManifest(installPath));
      } catch (error) {
        noteSuppressedError("claude-plugin-installer.version", error, "probe");
      }
      return { name: pluginName, marketplace, ...(version ? { version } : {}) };
    });
}

export function uninstallMokunPlugin(
  homeDir: string,
  name: string
): { success: boolean; error?: string } {
  const record = existingRecord(homeDir, name);
  if (!record) return { success: false, error: `No Mokun-installed plugin named "${name}".` };
  const root = path.resolve(mokunPluginsRoot(homeDir));
  const installPath = path.resolve(record.installPath);
  if (!installPath.startsWith(root + path.sep)) {
    return { success: false, error: "Refusing to remove a plugin outside Mokun's plugins folder." };
  }
  rmSync(installPath, { recursive: true, force: true });
  const namespaceDir = path.dirname(installPath);
  if (namespaceDir !== root && existsSync(namespaceDir) && readdirSync(namespaceDir).length === 0) {
    rmSync(namespaceDir, { recursive: true, force: true });
  }
  writeMokunPluginRegistry(
    homeDir,
    readMokunPluginRegistry(homeDir).filter(
      (entry) => normalizeSkillIdSegment(entry.name) !== normalizeSkillIdSegment(record.name)
    )
  );
  return { success: true };
}
