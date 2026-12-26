/**
 * Measured OS-sandbox readiness — the one owner of "can this machine contain
 * local execution right now, and if not, what does the user do about it".
 *
 * Never inferred from the requested mode or from a helper merely existing:
 *   - macOS: `/usr/bin/sandbox-exec` (part of the OS);
 *   - Linux: bubblewrap present AND a real probe through the same argv the
 *     shell uses succeeds (a bwrap that cannot create namespaces — e.g.
 *     Ubuntu 24.04+ AppArmor userns restriction on a non-packaged binary —
 *     is not ready);
 *   - Windows: srt-win present, sandbox account provisioned, WFP filters
 *     installed, and this process's sandbox session initialized. An install
 *     that keeps loopback closed is ready too, and offers the setup again.
 *
 * The spawn planner reads the cached result synchronously
 * (`getCachedOsSandboxReadiness`); `prepareOsShellSandbox` refreshes it ahead
 * of spawns. Mode (`off | prefer | require`) is not recorded here — callers
 * combine readiness with `getShellSandboxRuntimeConfig()`.
 */

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import { buildBwrapArgv, resolveBwrapExecutable } from "./linux-bwrap.js";
import type { ShellSandboxProfileInput } from "./types.js";
import { installWindowsSandbox, probeWindowsSandbox } from "./windows-sandbox.js";
import {
  isWindowsSandboxSessionReady,
  windowsLoopbackClosed,
  prepareWindowsSandboxSession,
  windowsSandboxSessionError
} from "./windows-sandbox-session.js";

const SANDBOX_EXEC_PATH = "/usr/bin/sandbox-exec";
const PROBE_TIMEOUT_MS = 5_000;

export type OsSandboxHelper = "sandbox-exec" | "bwrap" | "srt-win";

export interface OsSandboxReadiness {
  platform: NodeJS.Platform;
  helper: OsSandboxHelper | null;
  helperPath: string | null;
  /** Measured: the next sandboxed spawn can be contained. */
  ready: boolean;
  /** Why not ready (first line of the measured failure). */
  reason?: string;
  /** What the user can do about it. */
  remediation?: string;
  /** Windows: the one-time machine setup can be offered. */
  canInstall: boolean;
  /** Windows, ready: the install keeps local servers out of the sandbox's reach; running the setup again opens them. */
  loopbackClosed?: true;
  checkedAt: number;
}

export const LINUX_BWRAP_INSTALL_HINT =
  "Install bubblewrap from your distribution (Debian/Ubuntu: sudo apt install bubblewrap · " +
  "Fedora: sudo dnf install bubblewrap · Arch: sudo pacman -S bubblewrap), then Recheck.";

export const LINUX_USERNS_HINT =
  "bubblewrap is installed but cannot create a sandbox: unprivileged user namespaces are blocked. " +
  "Use the distribution's bubblewrap package at /usr/bin/bwrap (Ubuntu 24.04+ ships an AppArmor profile for it), " +
  "or allow unprivileged user namespaces, then Recheck.";

export interface ProbeResult {
  code: number | null;
  stderr: string;
}

export type ProbeRunner = (argv: string[]) => Promise<ProbeResult>;

const runProbe: ProbeRunner = (argv) =>
  new Promise((resolve) => {
    const [binary, ...args] = argv;
    if (!binary) {
      resolve({ code: null, stderr: "empty probe argv" });
      return;
    }
    let stderr = "";
    const child = spawn(binary, args, { stdio: ["ignore", "ignore", "pipe"] });
    const timer = setTimeout(() => child.kill("SIGKILL"), PROBE_TIMEOUT_MS);
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ code: null, stderr: error.message });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stderr });
    });
  });

/** Probe bwrap through the real profile argv (offline, read-only workspace). */
export async function probeLinuxSandbox(run: ProbeRunner = runProbe): Promise<OsSandboxReadiness> {
  const helperPath = resolveBwrapExecutable();
  const base = {
    platform: "linux" as const,
    helper: "bwrap" as const,
    helperPath,
    canInstall: false,
    checkedAt: Date.now()
  };
  if (!helperPath) {
    return {
      ...base,
      ready: false,
      reason: "bubblewrap (bwrap) is not installed.",
      remediation: LINUX_BWRAP_INSTALL_HINT
    };
  }
  const { argv } = buildBwrapArgv(
    { workspaceRoot: os.tmpdir(), fullNetwork: false, workspaceWritable: false },
    ["/bin/sh", "-c", ":"]
  );
  const result = await run(argv);
  if (result.code === 0) return { ...base, ready: true };
  const reason = result.stderr.trim().split("\n")[0] || `bwrap exited with ${String(result.code)}`;
  const userns = /namespace|uid map|operation not permitted|permission denied/i.test(result.stderr);
  return {
    ...base,
    ready: false,
    reason,
    remediation: userns ? LINUX_USERNS_HINT : LINUX_BWRAP_INSTALL_HINT
  };
}

function probeDarwinSandbox(exists: (path: string) => boolean): OsSandboxReadiness {
  const present = exists(SANDBOX_EXEC_PATH);
  return {
    platform: "darwin",
    helper: "sandbox-exec",
    helperPath: present ? SANDBOX_EXEC_PATH : null,
    ready: present,
    canInstall: false,
    checkedAt: Date.now(),
    ...(present ? {} : { reason: "/usr/bin/sandbox-exec is unavailable." })
  };
}

async function probeWindows(): Promise<OsSandboxReadiness> {
  const probe = await probeWindowsSandbox();
  return {
    platform: "win32",
    helper: "srt-win",
    helperPath: probe.helperPath,
    ready: probe.ready,
    canInstall: probe.canInstall,
    checkedAt: Date.now(),
    ...(probe.reason ? { reason: probe.reason } : {}),
    ...(probe.remediation ? { remediation: probe.remediation } : {})
  };
}

/** Last machine probe for this platform (Windows: without the session layer). */
let cached: OsSandboxReadiness | null = null;

/**
 * Windows readiness also needs this process's sandbox session: a provisioned
 * machine whose session failed (or is still starting) is not ready. The
 * machine setup is done then, so running it again is not offered: it cannot
 * mend a session the library refused. A session that found loopback closed
 * offers the setup again, which upgrades it.
 */
function withWindowsSession(machine: OsSandboxReadiness): OsSandboxReadiness {
  if (machine.platform !== "win32" || !machine.ready) return machine;
  if (isWindowsSandboxSessionReady()) {
    return windowsLoopbackClosed()
      ? { ...machine, canInstall: true, loopbackClosed: true }
      : machine;
  }
  const session: OsSandboxReadiness = {
    ...machine,
    ready: false,
    canInstall: false,
    reason: windowsSandboxSessionError() ?? "The Windows sandbox session is starting."
  };
  delete session.remediation;
  return session;
}

export function getCachedOsSandboxReadiness(): OsSandboxReadiness | null {
  return cached ? withWindowsSession(cached) : null;
}

/** Test seam. */
export function setCachedOsSandboxReadinessForTest(value: OsSandboxReadiness | null): void {
  cached = value;
}

/** Re-measure this platform's machine readiness and cache it. */
export async function refreshOsSandboxReadiness(
  deps: {
    platform?: NodeJS.Platform;
    runProbe?: ProbeRunner;
    exists?: (path: string) => boolean;
  } = {}
): Promise<OsSandboxReadiness> {
  const platform = deps.platform ?? process.platform;
  if (platform === "darwin") cached = probeDarwinSandbox(deps.exists ?? existsSync);
  else if (platform === "linux") cached = await probeLinuxSandbox(deps.runProbe);
  else if (platform === "win32") cached = await probeWindows();
  else {
    cached = {
      platform,
      helper: null,
      helperPath: null,
      ready: false,
      canInstall: false,
      checkedAt: Date.now(),
      reason: `No OS sandbox adapter for ${platform}.`
    };
  }
  return withWindowsSession(cached);
}

/**
 * Ready the sandbox ahead of spawns: measure once (or again on `recheck`),
 * and on Windows make sure this process's session exists and covers the
 * profile's writable roots. Idempotent and cheap once ready; never throws —
 * failures become the readiness reason.
 */
export async function prepareOsShellSandbox(
  profile: ShellSandboxProfileInput,
  options: {
    recheck?: boolean;
    probe?: Parameters<typeof refreshOsSandboxReadiness>[0];
  } = {}
): Promise<OsSandboxReadiness> {
  if (options.recheck || !cached) await refreshOsSandboxReadiness(options.probe);
  // The machine's own readiness decides: the refresh's answer already folds in
  // the session this call is about to start, and would read "not ready" for it.
  const machine = cached;
  if (machine?.platform === "win32" && machine.ready) {
    await prepareWindowsSandboxSession(profile);
  }
  return machine ? withWindowsSession(machine) : refreshOsSandboxReadiness(options.probe);
}

export interface OsSandboxSetupOutcome {
  readiness: OsSandboxReadiness;
  cancelled: boolean;
  error?: string;
}

/** Windows one-time machine setup, then re-measure. Other platforms: re-measure only. */
export async function setupOsSandbox(): Promise<OsSandboxSetupOutcome> {
  if (process.platform !== "win32") {
    return { readiness: await refreshOsSandboxReadiness(), cancelled: false };
  }
  const outcome = await installWindowsSandbox();
  return {
    readiness: await refreshOsSandboxReadiness(),
    cancelled: outcome.cancelled,
    ...(outcome.error ? { error: outcome.error } : {})
  };
}

/** Actionable fail-closed copy for a `require` spawn on an unready machine. */
export function osSandboxUnavailableMessage(
  readiness: OsSandboxReadiness | null,
  fallback: string
): string {
  if (!readiness || readiness.ready) return fallback;
  const parts = [
    `Local command execution needs the OS sandbox, which is not ready: ${readiness.reason ?? fallback}`
  ];
  if (readiness.remediation) parts.push(readiness.remediation);
  return parts.join(" ");
}
