/**
 * Platform and availability probes of the OS shell sandbox: which helper this
 * machine has, whether it is measured working, and whether the next spawn is
 * wrapped.
 */

import { existsSync } from "node:fs";

import { isBwrapAvailable } from "./linux-bwrap.js";
import { getCachedOsSandboxReadiness } from "./os-sandbox-readiness.js";
import { getShellSandboxRuntimeConfig } from "./sandbox-runtime-config.js";
import { isWindowsSandboxSessionReady } from "./windows-sandbox.js";

export const SANDBOX_EXEC_PATH = "/usr/bin/sandbox-exec";

export function isDarwin(): boolean {
  return process.platform === "darwin";
}

export function isLinux(): boolean {
  return process.platform === "linux";
}

export function isWindows(): boolean {
  return process.platform === "win32";
}

export function isSandboxExecAvailable(): boolean {
  return isDarwin() && existsSync(SANDBOX_EXEC_PATH);
}

/** A bwrap that exists but failed the readiness probe (e.g. userns blocked). */
export function linuxBwrapMeasuredBroken(): boolean {
  const readiness = getCachedOsSandboxReadiness();
  return readiness?.platform === "linux" && readiness.helperPath !== null && !readiness.ready;
}

/**
 * True when the current platform has a usable OS containment helper — measured
 * where a probe ran (`os-sandbox-readiness.ts`), never inferred from the mode.
 */
export function isOsSandboxHelperAvailable(): boolean {
  if (isDarwin()) return isSandboxExecAvailable();
  if (isLinux()) return isBwrapAvailable() && !linuxBwrapMeasuredBroken();
  if (isWindows()) return isWindowsSandboxSessionReady();
  return false;
}

/**
 * True when the next un-escalated shell spawn would be OS-wrapped.
 * Requires a live helper — `require` without an adapter fails at spawn, it
 * must not look "active" for permission auto-allow.
 */
export function isOsShellSandboxActive(): boolean {
  const config = getShellSandboxRuntimeConfig();
  if (config.mode === "off") return false;
  return isOsSandboxHelperAvailable();
}

/** The sandbox settings open no way out by themselves: no full network, no Docker socket. */
export function shellSandboxSettingsAreClosed(): boolean {
  const config = getShellSandboxRuntimeConfig();
  return !config.fullNetwork && !config.dockerAccess;
}

/**
 * True when the next un-escalated shell spawn is OS-wrapped with those settings
 * closed: it reaches the workspace, the caches, localhost and the package
 * registries, and nothing else.
 */
export function isOsShellSandboxClosed(): boolean {
  return isOsShellSandboxActive() && shellSandboxSettingsAreClosed();
}
