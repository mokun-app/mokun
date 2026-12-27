/**
 * The OS shell sandbox's runtime configuration: environment defaults, the
 * non-downgradable floor, and the settings the app applies on top.
 */

import os from "node:os";

import type { ShellSandboxConfig, ShellSandboxFilesystem } from "./types.js";

/** Prefer OS containment on platforms that have an adapter. */
export function defaultOsShellSandboxMode(): ShellSandboxConfig["mode"] {
  const raw = (process.env.MOKUN_OS_SHELL_SANDBOX ?? "").trim().toLowerCase();
  if (raw === "prefer" || raw === "require" || raw === "off") return raw;
  if (os.platform() === "darwin" || os.platform() === "linux" || os.platform() === "win32") {
    return "prefer";
  }
  return "off";
}

function resolveFullNetworkFromEnv(): boolean {
  const raw = (process.env.MOKUN_OS_SHELL_SANDBOX_FULL_NETWORK ?? "").trim().toLowerCase();
  if (raw === "1" || raw === "true" || raw === "yes") return true;
  return false;
}

/** Local servers are on unless the environment switches them off. */
function resolveLocalServersFromEnv(): boolean {
  const raw = (process.env.MOKUN_OS_SHELL_SANDBOX_LOCAL_SERVERS ?? "").trim().toLowerCase();
  return !(raw === "0" || raw === "false" || raw === "no");
}

/** Docker access is opt-in: only an explicit yes grants the socket. */
function resolveDockerAccessFromEnv(): boolean {
  const raw = (process.env.MOKUN_OS_SHELL_SANDBOX_DOCKER ?? "").trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
}

function resolveFilesystemFromEnv(): ShellSandboxFilesystem {
  const raw = (process.env.MOKUN_OS_SHELL_SANDBOX_FILESYSTEM ?? "").trim().toLowerCase();
  return raw === "read-only" ? "read-only" : "workspace-write";
}

const DEFAULT_CONFIG: ShellSandboxConfig = {
  mode: defaultOsShellSandboxMode(),
  fullNetwork: resolveFullNetworkFromEnv(),
  localServers: resolveLocalServersFromEnv(),
  dockerAccess: resolveDockerAccessFromEnv(),
  filesystem: resolveFilesystemFromEnv()
};

let runtimeConfig: ShellSandboxConfig = { ...DEFAULT_CONFIG };

/** Mode strictness ranking for the non-downgradable floor. */
const SANDBOX_MODE_RANK: Record<ShellSandboxConfig["mode"], number> = {
  off: 0,
  prefer: 1,
  require: 2
};

/**
 * Immutable sandbox floor for embedded shells (Tauri sets this when spawning
 * the sidecar): local untrusted execution must never fall below this mode,
 * regardless of persisted settings or later env changes. Products that never
 * set the floor keep their `off | prefer | require` behavior unchanged.
 */
export function resolveSandboxFloor(): ShellSandboxConfig["mode"] | null {
  const raw = (process.env.MOKUN_OS_SHELL_SANDBOX_FLOOR ?? "").trim().toLowerCase();
  return raw === "off" || raw === "prefer" || raw === "require" ? raw : null;
}

function applySandboxFloor(mode: ShellSandboxConfig["mode"]): ShellSandboxConfig["mode"] {
  const floor = resolveSandboxFloor();
  if (!floor) return mode;
  return SANDBOX_MODE_RANK[mode] < SANDBOX_MODE_RANK[floor] ? floor : mode;
}

export function getShellSandboxRuntimeConfig(): ShellSandboxConfig {
  return runtimeConfig;
}

export function setShellSandboxRuntimeConfig(config: Partial<ShellSandboxConfig>): void {
  const merged = { ...runtimeConfig, ...config };
  merged.mode = applySandboxFloor(merged.mode);
  runtimeConfig = merged;
}

/** Sync runtime sandbox config from persisted app settings. */
export function applyShellSandboxSettings(settings: {
  shellOsSandboxMode?: ShellSandboxConfig["mode"];
  shellSandboxFullNetwork?: boolean;
  shellSandboxLocalServers?: boolean;
  shellSandboxDockerAccess?: boolean;
  shellSandboxFilesystem?: ShellSandboxFilesystem;
}): void {
  setShellSandboxRuntimeConfig({
    mode: settings.shellOsSandboxMode ?? runtimeConfig.mode,
    fullNetwork:
      settings.shellSandboxFullNetwork === undefined
        ? runtimeConfig.fullNetwork
        : settings.shellSandboxFullNetwork,
    localServers: settings.shellSandboxLocalServers ?? runtimeConfig.localServers,
    dockerAccess: settings.shellSandboxDockerAccess ?? runtimeConfig.dockerAccess,
    filesystem: settings.shellSandboxFilesystem ?? runtimeConfig.filesystem
  });
}

export function resetShellSandboxRuntimeConfig(): void {
  runtimeConfig = {
    ...DEFAULT_CONFIG,
    mode: applySandboxFloor(DEFAULT_CONFIG.mode)
  };
}
