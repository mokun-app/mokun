/**
 * Installing an MCP Bundle (`.mcpb` / `.dxt`): preview reads the manifest and
 * pins the archive's digest; install refuses a changed archive, extracts it
 * through the backup plane's validated zip reader into host staging, moves it
 * to `<config dir>/mcp-bundles/<name>/` and answers the stdio server entry the
 * caller adds like any pasted server. A signed bundle carries its CMS block
 * after the zip; it is cut off before extraction and not verified.
 */

import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
import os from "node:os";
import path from "node:path";

import { extractZip, openZipEntries, type ZipLimits } from "../backup/zip-archive.js";
import { makeHostStagingDirSync } from "../platform/host-staging.js";
import {
  mcpbHostDirs,
  mcpbIncompatibility,
  resolveMcpbDefault,
  resolveMcpbLaunch,
  resolveMcpbUserValues,
  type McpbHostDirs,
  type McpbUserValues
} from "./mcpb-launch.js";
import {
  parseMcpbManifest,
  type McpbConfigValue,
  type McpbManifest,
  type McpbServerType,
  type McpbUserConfigField
} from "./mcpb-manifest.js";

const MANIFEST = "manifest.json";
const SIGNATURE_START = Buffer.from("MCPB_SIG_V1");
const SIGNATURE_END = Buffer.from("MCPB_SIG_END");

/** @provenance cap a bundle ships its dependencies (node_modules, a venv); larger than any document archive */
export const MCPB_MAX_ARCHIVE_BYTES = 1024 * 1024 * 1024;

/** @provenance cap entry count and expansion one bundle install may claim */
const MCPB_LIMITS: ZipLimits = { maxEntries: 200_000, maxExpandedBytes: 4 * 1024 * 1024 * 1024 };

/** @provenance cap a manifest is a small JSON file */
const MCPB_MANIFEST_MAX_BYTES = 1024 * 1024;

export interface McpbPreviewField extends Omit<McpbUserConfigField, "default"> {
  /** The default with its variables resolved for this host. */
  default?: McpbConfigValue;
}

export interface McpbPreview {
  /** sha256 of the archive — `installMcpBundle` requires it. */
  digest: string;
  name: string;
  displayName: string;
  version: string;
  description: string;
  author?: string;
  serverType: McpbServerType;
  userConfig: McpbPreviewField[];
  tools: Array<{ name: string; description?: string }>;
  signed: boolean;
  /** Set when this host cannot run it; install refuses then. */
  incompatibility?: string;
  /** True when a bundle of this name is installed already (install replaces it). */
  installed: boolean;
}

export interface McpbInstallResult {
  name: string;
  installDir: string;
  /** One `mcpServers` document, added through the same path as pasted JSON. */
  serverJson: string;
  /** Answers of `sensitive` fields as they appear in `serverJson`: the host seals them before the entry is stored. */
  sensitiveValues: string[];
}

interface McpbHost {
  bundlesRoot: string;
  platform?: NodeJS.Platform;
  homeDir?: string;
}

export function mcpBundlesRoot(configDir: string): string {
  return path.join(configDir, "mcp-bundles");
}

/** The folder a bundle installs to: one per manifest name, never outside the root. */
export function mcpBundleInstallDir(bundlesRoot: string, name: string): string {
  const folder = name
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[.-]+/, "");
  return path.join(bundlesRoot, folder || "bundle");
}

function archiveBytes(archivePath: string): Buffer {
  if (!path.isAbsolute(archivePath) || !existsSync(archivePath)) {
    throw new Error("The bundle file was not found.");
  }
  if (statSync(archivePath).size > MCPB_MAX_ARCHIVE_BYTES) {
    throw new Error("The bundle is too large to install.");
  }
  return readFileSync(archivePath);
}

/** The zip part of a signed bundle; an unsigned one is returned whole. */
function zipPart(bytes: Buffer): { zip: Buffer; signed: boolean } {
  if (!bytes.subarray(bytes.length - SIGNATURE_END.length).equals(SIGNATURE_END)) {
    return { zip: bytes, signed: false };
  }
  const start = bytes.lastIndexOf(SIGNATURE_START);
  return start > 0
    ? { zip: bytes.subarray(0, start), signed: true }
    : { zip: bytes, signed: false };
}

function readManifest(zipPath: string): McpbManifest {
  const entry = openZipEntries(zipPath).find((candidate) => candidate.name === MANIFEST);
  if (!entry) throw new Error("Not an MCP bundle (manifest.json is missing).");
  if (entry.size > MCPB_MANIFEST_MAX_BYTES) throw new Error("manifest.json is too large.");
  return parseMcpbManifest(JSON.parse(entry.read().toString("utf8")) as unknown);
}

interface StagedBundle {
  dir: string;
  zipPath: string;
  digest: string;
  signed: boolean;
}

function withStagedArchive<T>(archivePath: string, fn: (staged: StagedBundle) => T): T {
  const bytes = archiveBytes(archivePath);
  const digest = createHash("sha256").update(bytes).digest("hex");
  const { zip, signed } = zipPart(bytes);
  const dir = makeHostStagingDirSync("mokun-mcpb-");
  try {
    const zipPath = path.join(dir, "bundle.zip");
    writeFileSync(zipPath, zip, { mode: 0o600 });
    return fn({ dir, zipPath, digest, signed });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function hostOf(host: McpbHost): { platform: NodeJS.Platform; dirs: McpbHostDirs } {
  return {
    platform: host.platform ?? process.platform,
    dirs: mcpbHostDirs(host.homeDir ?? os.homedir())
  };
}

export function previewMcpBundle(archivePath: string, host: McpbHost): McpbPreview {
  const { platform, dirs } = hostOf(host);
  return withStagedArchive(archivePath, ({ zipPath, digest, signed }) => {
    const manifest = readManifest(zipPath);
    const incompatibility = mcpbIncompatibility(manifest, platform);
    return {
      digest,
      name: manifest.name,
      displayName: manifest.displayName,
      version: manifest.version,
      description: manifest.description,
      ...(manifest.author ? { author: manifest.author } : {}),
      serverType: manifest.serverType,
      userConfig: manifest.userConfig.map((field) => {
        const { default: _raw, ...rest } = field;
        const resolved = resolveMcpbDefault(field, dirs);
        return resolved === undefined ? rest : { ...rest, default: resolved };
      }),
      tools: manifest.tools,
      signed,
      ...(incompatibility ? { incompatibility } : {}),
      installed: existsSync(mcpBundleInstallDir(host.bundlesRoot, manifest.name))
    };
  });
}

/** Move the extracted tree into place; the old install goes only once the new one is complete. */
function placeBundle(extracted: string, installDir: string): void {
  mkdirSync(path.dirname(installDir), { recursive: true });
  const previous = `${installDir}.previous-${process.pid}`;
  rmSync(previous, { recursive: true, force: true });
  if (existsSync(installDir)) renameSync(installDir, previous);
  try {
    renameSync(extracted, installDir);
  } catch (error) {
    if (existsSync(previous)) renameSync(previous, installDir);
    throw error;
  }
  rmSync(previous, { recursive: true, force: true });
}

function sensitiveAnswers(
  fields: readonly McpbUserConfigField[],
  values: McpbUserValues
): string[] {
  const out = new Set<string>();
  for (const field of fields) {
    const value = field.sensitive ? values[field.key] : undefined;
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      out.add(value.join(","));
      value.forEach((entry) => out.add(entry));
    } else {
      out.add(String(value));
    }
  }
  out.delete("");
  return [...out];
}

export function installMcpBundle(
  input: { archivePath: string; expectedDigest: string; userConfig: Record<string, unknown> },
  host: McpbHost
): McpbInstallResult {
  const { platform, dirs } = hostOf(host);
  return withStagedArchive(input.archivePath, ({ dir, zipPath, digest }) => {
    if (digest !== input.expectedDigest) {
      throw new Error("The bundle changed since the preview — open it again.");
    }
    const manifest = readManifest(zipPath);
    const incompatibility = mcpbIncompatibility(manifest, platform);
    if (incompatibility) throw new Error(incompatibility);
    const values = resolveMcpbUserValues(manifest.userConfig, input.userConfig, dirs);
    const extracted = path.join(dir, "content");
    mkdirSync(extracted);
    extractZip(zipPath, extracted, MCPB_LIMITS);
    const installDir = mcpBundleInstallDir(host.bundlesRoot, manifest.name);
    const launch = resolveMcpbLaunch(manifest, { installDir, platform, values, dirs });
    placeBundle(extracted, installDir);
    const server = {
      command: launch.command,
      args: launch.args,
      ...(Object.keys(launch.env).length > 0 ? { env: launch.env } : {}),
      cwd: launch.cwd
    };
    return {
      name: manifest.name,
      installDir,
      serverJson: JSON.stringify({ mcpServers: { [manifest.name]: server } }),
      sensitiveValues: sensitiveAnswers(manifest.userConfig, values)
    };
  });
}

/** Remove a bundle's folder when its server entry is removed; a path outside the root is never touched. */
export function removeMcpBundleDir(bundlesRoot: string, cwd: string | undefined): boolean {
  if (!cwd) return false;
  const root = path.resolve(bundlesRoot);
  const target = path.resolve(cwd);
  if (path.dirname(target) !== root || !existsSync(target)) return false;
  rmSync(target, { recursive: true, force: true });
  return true;
}
