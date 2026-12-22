import path from "node:path";

import { getGlobalConfigDirFromEnv } from "@mokun/core";

import { HOST_ONLY_ENV_KEYS, isCredentialEnvKey } from "../platform/host-only-env.js";
import { hostSpawnCwd } from "../platform/host-spawn-cwd.js";
import { envValue } from "../platform/user-tool-env.js";
import { trimTrailing } from "../utils/char-trim.js";

const BASE_ENV_ALLOWLIST = new Set([
  "PATH",
  "HOME",
  "TMPDIR",
  "TEMP",
  "TMP",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "LC_MESSAGES",
  "TERM",
  "SHELL",
  "USER",
  "LOGNAME",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_CACHE_HOME",
  "XDG_RUNTIME_DIR"
]);

/** The host's own node variables, plus NODE_OPTIONS: a filtered child gets no preloads. */
const FILTERED_ENV_BLOCKLIST = new Set([...HOST_ONLY_ENV_KEYS, "NODE_OPTIONS"]);

function isAllowedEnvKey(key: string): boolean {
  if (BASE_ENV_ALLOWLIST.has(key)) return true;
  if (key.startsWith("NODE_") && !FILTERED_ENV_BLOCKLIST.has(key)) return true;
  if (key.startsWith("MOKUN_")) return !isCredentialEnvKey(key);
  return false;
}

/**
 * Launcher caches a host-spawned MCP child uses (`npx -y`, `uvx`, `bunx`,
 * `deno run npm:`, `pnpm dlx`, `yarn dlx`). The shell sandbox may write the
 * user's own launcher caches, and an `npx` cache entry is code the next launch
 * runs with the user's credentials, so host launches get caches under the
 * config dir, which the sandbox denies.
 */
const HOST_LAUNCHER_CACHE_DIRS: Record<string, string> = {
  npm_config_cache: "npm",
  npm_config_cache_dir: "pnpm",
  YARN_CACHE_FOLDER: "yarn",
  UV_CACHE_DIR: "uv",
  BUN_INSTALL_CACHE_DIR: "bun",
  DENO_DIR: "deno",
  PIP_CACHE_DIR: "pip"
};

/** Env that points every host-launched package launcher at Mokun-private caches. */
export function hostLauncherCacheEnv(homeDir: string, appData?: string): Record<string, string> {
  const configDir = getGlobalConfigDirFromEnv({ homeDir, env: { APPDATA: appData } });
  const root = path.join(configDir, "host-launcher-caches");
  const env: Record<string, string> = {};
  for (const [key, dir] of Object.entries(HOST_LAUNCHER_CACHE_DIRS)) {
    env[key] = path.join(root, dir);
  }
  return env;
}

export interface StdioMcpChildSpawn {
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd: string;
}

/**
 * Argv/env/cwd for a stdio MCP child.
 *
 * OS shell sandbox is the owner for model-authored shell / `run_analysis`,
 * not for user-consented MCP. Wrapping MCP in that workspace-write Seatbelt
 * profile blocks Chromium user-data dirs and mach-register (Playwright).
 * Claude Code, Codex, and Cursor keep the same split: Seatbelt on shell,
 * host process + env filter + tool policy on MCP.
 */
export function resolveStdioMcpChildSpawn(input: {
  command: string;
  args?: string[];
  parentEnv: NodeJS.ProcessEnv;
  systemTmpDir: string;
  homeDir: string;
  perServerEnv?: Record<string, string>;
  cwd?: string;
  /**
   * Set only for a repo server the user approved for this workspace. Any other
   * server runs in a Mokun-owned dir: a repo `.npmrc`, `node_modules` or
   * `pyproject.toml` would otherwise steer `npx -y` / `uvx` launchers into
   * unsandboxed attacker code that holds the server's tokens.
   */
  workspaceRoot?: string;
}): StdioMcpChildSpawn {
  const command = input.command.trim();
  if (!command) {
    throw new Error("stdio MCP spawn missing command");
  }
  const childEnv = buildMcpChildEnv(input.parentEnv, {
    systemTmpDir: input.systemTmpDir,
    launcherCaches: hostLauncherCacheEnv(input.homeDir, input.parentEnv.APPDATA),
    ...(input.perServerEnv ? { perServerEnv: input.perServerEnv } : {})
  });
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(childEnv)) {
    if (typeof value === "string") env[key] = value;
  }
  const cwd = input.cwd?.trim() || input.workspaceRoot?.trim() || hostSpawnCwd();
  return { command, args: input.args ?? [], env, cwd };
}

/**
 * Build a minimal environment for stdio MCP child processes.
 * Secrets from the parent process are never inherited: a server that needs a
 * variable names it in its own `env`.
 */
export function buildMcpChildEnv(
  parentEnv: NodeJS.ProcessEnv,
  options: {
    systemTmpDir: string;
    perServerEnv?: Record<string, string>;
    /** Defaults beneath the inherited env and the server's own env: those are the user's choice. */
    launcherCaches?: Record<string, string>;
    /** Defaults to the host platform. */
    platform?: NodeJS.Platform;
    /** Folder of the Node that runs Mokun; defaults to `process.execPath`'s. */
    runtimeNodeDir?: string;
  }
): Record<string, string> {
  const filtered: Record<string, string> = {};
  for (const [key, value] of Object.entries(parentEnv)) {
    if (value === undefined) continue;
    if (isAllowedEnvKey(key)) {
      filtered[key] = value;
    }
  }

  filtered.TMPDIR = options.systemTmpDir;
  filtered.TEMP = options.systemTmpDir;
  filtered.TMP = options.systemTmpDir;
  const platform = options.platform ?? process.platform;
  filtered.PATH = buildRichPath(
    filtered.PATH ?? envValue(parentEnv, "PATH", platform),
    platform,
    process.env,
    options.runtimeNodeDir ?? path.dirname(process.execPath)
  );

  return {
    ...(options.launcherCaches ?? {}),
    ...filtered,
    ...(options.perServerEnv ?? {})
  };
}

/**
 * Build a PATH string that includes common tool locations missing when a
 * GUI app launches Node without a full shell environment. Windows keeps the
 * inherited entries and adds only the bundled tool dirs: the POSIX locations
 * do not exist there.
 */
export function buildRichPath(
  existingPath: string | undefined,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  /**
   * Folder of the Node Mokun runs on: a server that launches `node` (an `.mcpb`
   * bundle, a hand-written entry) finds the shipped one when the user has none.
   * Last, so any Node found on the user's PATH or the tool folders still wins.
   */
  runtimeNodeDir?: string
): string {
  const win = platform === "win32";
  const flavor = win ? path.win32 : path.posix;
  const home = env.HOME ?? env.USERPROFILE ?? "";
  const resources = env.MOKUN_RESOURCES;
  const bundled = resources
    ? [resources, flavor.join(resources, "tools", "bin")]
    : env.MOKUN_BUNDLED_TOOLS
      ? [flavor.join(env.MOKUN_BUNDLED_TOOLS, "bin")]
      : [];
  const posixExtra = win
    ? []
    : [
        "/opt/homebrew/bin",
        "/opt/homebrew/sbin",
        "/usr/local/bin",
        "/usr/local/sbin",
        `${home}/.npm-global/bin`,
        `${home}/.nvm/versions/node/current/bin`,
        `${home}/.local/share/fnm/aliases/default/bin`,
        `${home}/.bun/bin`,
        `${home}/.local/bin`,
        `${home}/Library/pnpm`,
        `${home}/.cargo/bin`,
        "/usr/bin",
        "/bin",
        "/usr/sbin",
        "/sbin"
      ];

  const parts = [
    ...(existingPath ? existingPath.split(flavor.delimiter) : []),
    ...bundled,
    ...posixExtra,
    ...(runtimeNodeDir ? [runtimeNodeDir] : [])
  ];

  // Windows paths ignore case and a trailing separator; POSIX entries compare verbatim.
  const identity = (entry: string): string =>
    win ? trimTrailing(entry, "\\/").toLowerCase() : entry;
  const seen = new Set<string>();
  return parts
    .filter((entry) => entry && !seen.has(identity(entry)) && seen.add(identity(entry)))
    .join(flavor.delimiter);
}
