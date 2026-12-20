/**
 * An installed MCP Bundle → the stdio launch Mokun stores in `mcp.json`:
 * the user's answers checked against `user_config`, the platform override
 * applied, and the manifest's variables (`${__dirname}`, `${HOME}`,
 * `${user_config.KEY}`, …) substituted once, at install. The stored entry is
 * then an ordinary stdio server: same spawn, env filter and trust as any other.
 */

import path from "node:path";

import type {
  McpbConfigValue,
  McpbLaunchSpec,
  McpbManifest,
  McpbUserConfigField
} from "./mcpb-manifest.js";

export interface McpbHostDirs {
  home: string;
  desktop: string;
  documents: string;
  downloads: string;
}

export interface McpbLaunch {
  command: string;
  args: string[];
  env: Record<string, string>;
  /** The bundle's own folder: relative paths in a manifest resolve against it. */
  cwd: string;
}

export type McpbUserValues = Record<string, McpbConfigValue>;

export function mcpbHostDirs(home: string): McpbHostDirs {
  return {
    home,
    desktop: path.join(home, "Desktop"),
    documents: path.join(home, "Documents"),
    downloads: path.join(home, "Downloads")
  };
}

const VARIABLE = /\$\{([^}]+)\}/g;

function hostVariable(name: string, dirs: McpbHostDirs, installDir: string): string | undefined {
  switch (name) {
    case "__dirname":
      return installDir;
    case "HOME":
      return dirs.home;
    case "DESKTOP":
      return dirs.desktop;
    case "DOCUMENTS":
      return dirs.documents;
    case "DOWNLOADS":
      return dirs.downloads;
    case "pathSeparator":
    case "/":
      return path.sep;
    default:
      return undefined;
  }
}

function asText(value: McpbConfigValue | undefined): string {
  if (value === undefined) return "";
  return Array.isArray(value) ? value.join(",") : String(value);
}

/** Variables inside one string; an unknown variable stays as written. */
function substitute(
  value: string,
  values: McpbUserValues,
  dirs: McpbHostDirs,
  installDir: string
): string {
  return value.replace(VARIABLE, (whole, name: string) => {
    if (name.startsWith("user_config.")) return asText(values[name.slice("user_config.".length)]);
    return hostVariable(name, dirs, installDir) ?? whole;
  });
}

/** A default as the user will see it: `${HOME}/Documents` → the real folder. */
export function resolveMcpbDefault(
  field: McpbUserConfigField,
  dirs: McpbHostDirs
): McpbConfigValue | undefined {
  const fallback = field.default;
  if (typeof fallback === "string") return substitute(fallback, {}, dirs, "");
  if (Array.isArray(fallback)) return fallback.map((entry) => substitute(entry, {}, dirs, ""));
  return fallback;
}

function coerce(field: McpbUserConfigField, raw: unknown): McpbConfigValue | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  if (field.type === "boolean") return raw === true || raw === "true";
  if (field.type === "number") {
    const number = typeof raw === "number" ? raw : Number(raw);
    if (!Number.isFinite(number)) throw new Error(`${field.title} must be a number.`);
    if (field.min !== undefined && number < field.min) {
      throw new Error(`${field.title} must be at least ${field.min}.`);
    }
    if (field.max !== undefined && number > field.max) {
      throw new Error(`${field.title} must be at most ${field.max}.`);
    }
    return number;
  }
  if (field.multiple) {
    const list = (Array.isArray(raw) ? (raw as unknown[]) : [raw]).filter(
      (entry): entry is string => typeof entry === "string" && entry.trim() !== ""
    );
    return list.length > 0 ? list : undefined;
  }
  if (typeof raw === "string") return raw;
  if (typeof raw === "number" || typeof raw === "boolean") return String(raw);
  throw new Error(`${field.title} must be text.`);
}

/**
 * The supplied answers checked against `user_config`: unknown keys dropped,
 * defaults filled in, a missing required field refused by its title.
 */
export function resolveMcpbUserValues(
  fields: readonly McpbUserConfigField[],
  supplied: Record<string, unknown>,
  dirs: McpbHostDirs
): McpbUserValues {
  const values: McpbUserValues = {};
  for (const field of fields) {
    const value = coerce(field, supplied[field.key]) ?? resolveMcpbDefault(field, dirs);
    if (value === undefined) {
      if (field.required) throw new Error(`${field.title} is required.`);
      continue;
    }
    values[field.key] = value;
  }
  return values;
}

/** Field-level platform override: a key the override sets replaces the base one. */
function launchFor(manifest: McpbManifest, platform: NodeJS.Platform): McpbLaunchSpec {
  const config = manifest.mcpConfig;
  if (!config) return {};
  const override = config.platformOverrides[platform] ?? {};
  const { platformOverrides: _overrides, ...base } = config;
  return { ...base, ...override };
}

/** What a manifest without `mcp_config` runs: the host's launch for its server type. */
function defaultLaunch(manifest: McpbManifest, installDir: string, platform: NodeJS.Platform) {
  const entry = path.join(installDir, ...manifest.entryPoint.split("/"));
  switch (manifest.serverType) {
    case "uv":
      return { command: "uv", args: ["run", "--directory", installDir, manifest.entryPoint] };
    case "node":
      return { command: "node", args: [entry] };
    case "python":
      return { command: platform === "win32" ? "python" : "python3", args: [entry] };
    case "binary":
      return { command: entry, args: [] };
  }
}

/** A command written relative to the bundle (`server/tool`) runs the bundle's file; `.exe` is implied on Windows. */
function resolveCommand(
  command: string,
  manifest: McpbManifest,
  installDir: string,
  platform: NodeJS.Platform
): string {
  const relative = /[/\\]/.test(command) && !path.isAbsolute(command);
  const resolved = relative ? path.join(installDir, ...command.split(/[/\\]/)) : command;
  const needsExe =
    platform === "win32" && manifest.serverType === "binary" && !path.extname(resolved);
  return needsExe ? `${resolved}.exe` : resolved;
}

/** One manifest argument → zero or more launch arguments (a `multiple` answer spreads). */
function expandArg(
  arg: string,
  values: McpbUserValues,
  dirs: McpbHostDirs,
  installDir: string
): string[] {
  const whole = /^\$\{user_config\.([^}]+)\}$/.exec(arg);
  if (whole) {
    const value = values[whole[1]!];
    if (value === undefined) return [];
    return Array.isArray(value) ? value : [String(value)];
  }
  return [substitute(arg, values, dirs, installDir)];
}

export function resolveMcpbLaunch(
  manifest: McpbManifest,
  options: {
    installDir: string;
    platform: NodeJS.Platform;
    values: McpbUserValues;
    dirs: McpbHostDirs;
  }
): McpbLaunch {
  const { installDir, platform, values, dirs } = options;
  const spec = launchFor(manifest, platform);
  const fallback = defaultLaunch(manifest, installDir, platform);
  const command = substitute(spec.command ?? fallback.command, values, dirs, installDir);
  const args = (spec.args ?? (spec.command ? [] : fallback.args)).flatMap((arg) =>
    expandArg(arg, values, dirs, installDir)
  );
  const env = Object.fromEntries(
    Object.entries(spec.env ?? {}).map(([key, value]) => [
      key,
      substitute(value, values, dirs, installDir)
    ])
  );
  return {
    command: resolveCommand(command, manifest, installDir, platform),
    args,
    env,
    cwd: installDir
  };
}

/** Why this host cannot run the bundle, or `undefined` when it can. */
export function mcpbIncompatibility(
  manifest: McpbManifest,
  platform: NodeJS.Platform
): string | undefined {
  if (!manifest.platforms || manifest.platforms.includes(platform)) return undefined;
  return `${manifest.displayName} runs on ${manifest.platforms.join(", ")}, not on ${platform}.`;
}
