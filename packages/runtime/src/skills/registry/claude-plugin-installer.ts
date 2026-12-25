/**
 * Install a Claude Code plugin from a GitHub URL — without Claude Code.
 *
 *   preview   fetch (`github-repo-fetch.ts`) → locate the plugin root → read
 *             its components and warnings → digest; nothing is written
 *   install   fetch again, refuse when the digest differs from the previewed
 *             one (the repo moved since the user looked), copy into
 *             `<configDir>/plugins/<namespace>/<name>`, record provenance in
 *             the install registry (`mokun-plugin-registry.ts`)
 *   uninstall remove the folder and the registry record
 *
 * Installed plugins load through `resolveEnabledClaudePlugins` like Claude
 * Code's own: skills, commands and agents read-only; hooks only after the
 * imported-hooks approval; MCP servers as pending servers.
 */

import { cpSync, existsSync, readdirSync, realpathSync, renameSync, rmSync } from "node:fs";
import path from "node:path";

import { normalizeSkillIdSegment } from "../../utils/skill-identity.js";
import { computeSkillPackageDigest } from "../skill-hook-package-digest.js";
import { resolveEnabledClaudePlugins } from "../claude-plugin-skills.js";
import {
  mokunPluginsRoot,
  readMokunPluginRegistry,
  writeMokunPluginRegistry,
  MOKUN_PLUGIN_MARKETPLACE,
  type MokunPluginRecord,
  type MokunPluginSource
} from "../mokun-plugin-registry.js";
import {
  locateClaudePluginRoot,
  previewClaudePluginDir,
  type ClaudePluginLocalPreview
} from "./claude-plugin-preview.js";
import { fetchGitHubRepo, type FetchedGitHubRepo, type GitRunner } from "./github-repo-fetch.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

export interface ClaudePluginPreview extends ClaudePluginLocalPreview {
  source: MokunPluginSource;
  /** Tree digest the install must match (`expectedDigest`). */
  digest: string;
  installPath: string;
  /** Present when this plugin is already installed by Mokun. */
  existing?: { digest: string; installedAt: string; sameSource: boolean; unchanged: boolean };
}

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
}

interface PluginOptions {
  homeDir: string;
  git?: GitRunner;
}

interface StagedPlugin {
  fetched: FetchedGitHubRepo;
  pluginRoot: string;
  preview: ClaudePluginLocalPreview;
  digest: string;
  source: MokunPluginSource;
  namespace: string;
  installPath: string;
}

function sameSource(a: MokunPluginSource, b: MokunPluginSource): boolean {
  return (
    a.owner.toLowerCase() === b.owner.toLowerCase() &&
    a.repo.toLowerCase() === b.repo.toLowerCase() &&
    a.dir === b.dir
  );
}

async function stagePlugin(url: string, options: PluginOptions): Promise<StagedPlugin> {
  const fetched = await fetchGitHubRepo(url, {
    tempPrefix: "mokun-plugin-",
    ...(options.git ? { git: options.git } : {})
  });
  try {
    const pluginRoot = locateClaudePluginRoot(fetched.sourceDir, fetched.dir !== "");
    const preview = previewClaudePluginDir(pluginRoot);
    const digest = computeSkillPackageDigest(realpathSync(pluginRoot));
    if (!digest) throw new Error("The plugin is too large or holds links Mokun cannot pin.");
    const dir = path.relative(fetched.cloneDir, pluginRoot).split(path.sep).join("/");
    const namespace = normalizeSkillIdSegment(fetched.owner);
    return {
      fetched,
      pluginRoot,
      preview,
      digest,
      namespace,
      installPath: path.join(
        mokunPluginsRoot(options.homeDir),
        namespace,
        normalizeSkillIdSegment(preview.name)
      ),
      source: {
        url,
        owner: fetched.owner,
        repo: fetched.repo,
        ref: fetched.ref,
        dir,
        ...(fetched.commit ? { commit: fetched.commit } : {})
      }
    };
  } catch (error) {
    rmSync(fetched.cleanupDir, { recursive: true, force: true });
    throw error;
  }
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

export async function previewClaudePluginFromUrl(
  url: string,
  options: PluginOptions
): Promise<ClaudePluginPreview> {
  const staged = await stagePlugin(url, options);
  try {
    const existing = existingRecord(options.homeDir, staged.preview.name);
    const warnings = [...staged.preview.warnings];
    if (shadowedByClaudeCode(options.homeDir, staged.preview.name)) {
      warnings.push({
        code: "shadowed_by_claude_code",
        message: `Claude Code already has a plugin named "${staged.preview.name}" enabled — Mokun keeps using that copy while it stays enabled.`
      });
    }
    return {
      ...staged.preview,
      warnings,
      source: staged.source,
      digest: staged.digest,
      installPath: existing?.installPath ?? staged.installPath,
      ...(existing
        ? {
            existing: {
              digest: existing.digest,
              installedAt: existing.installedAt,
              sameSource: sameSource(existing.source, staged.source),
              unchanged: existing.digest === staged.digest
            }
          }
        : {})
    };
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

export async function installClaudePluginFromUrl(
  input: { url: string; expectedDigest: string },
  options: PluginOptions
): Promise<ClaudePluginInstallResult> {
  let staged: StagedPlugin;
  try {
    staged = await stagePlugin(input.url, options);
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
      installedAt: new Date().toISOString()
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

export function listMokunPlugins(homeDir: string): MokunPluginListEntry[] {
  return readMokunPluginRegistry(homeDir).map((record) => ({
    ...record,
    active: existsSync(record.installPath) && !shadowedByClaudeCode(homeDir, record.name)
  }));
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
