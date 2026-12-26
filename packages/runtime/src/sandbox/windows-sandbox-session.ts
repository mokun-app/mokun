/**
 * The one srt-win session of this process: set up ahead of spawns, extended
 * with kept write grants, and dropped when the machine setup changes.
 */
import path from "node:path";
import { setSandboxAccountsSource } from "../workspace/windows-repo-ownership.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import type { ShellSandboxProfileInput } from "./types.js";
import { resolveToolchainCachePaths, resolveMokunStateProtection } from "./cache-paths.js";
import { existsSync } from "node:fs";
import {
  type ProfileExclusionModules,
  clearMisplacedSecretFiles,
  secretDenyReadPaths,
  mokunStateFiles,
  refreshProfileGrant,
  sessionSecretDenies
} from "./windows-secret-exclusions.js";
import { hasErrorCode } from "./windows-errors.js";
import type { KeptGrantOptions } from "./windows-kept-grant.js";
import {
  type WindowsSandboxModules,
  srtWinSpawn,
  resolveSrtWinExecutable,
  loadModules,
  firstLine,
  setWindowsSandboxLibrary
} from "./windows-sandbox-library.js";

interface WindowsSession {
  modules: WindowsSandboxModules;
  helperPath: string;
  sandboxUserSid: string;
  /** The user the runtime runs as (owner of what the host creates). */
  userSid: string;
  /** Normalized write roots granted to the sandbox account for this process. */
  granted: string[];
  /** The loopback mode the session found installed; every spawn runs in it. */
  loopbackOpen: boolean;
  /** The profile read grant was current when the session started: the user's profile is readable. */
  profileRead: boolean;
  /** Denies the profile read grant records for every session: no spawn stamps them again. */
  recorded: ReadonlySet<string>;
  /**
   * State directories whose files the grant records: a file that appeared
   * there since is not granted at all, so no spawn stamps one either.
   */
  ungrantedFilesIn: readonly string[];
}

let session: WindowsSession | null = null;
let preparing: Promise<void> | null = null;
let sessionError: string | null = null;

setSandboxAccountsSource(() => {
  const current = session;
  return current
    ? {
        sandboxSid: current.sandboxUserSid,
        userSid: current.userSid,
        covers: (target) => isCovered(path.resolve(target), current.granted)
      }
    : null;
});

/** Test seam: inject fake library modules (null restores the real import). */
export function setWindowsSandboxModulesForTest(modules: WindowsSandboxModules | null): void {
  setWindowsSandboxLibrary(modules);
  resetWindowsSandboxSession();
}

function resetWindowsSandboxSession(): void {
  session = null;
  preparing = null;
  sessionError = null;
}

/** Release the library's session so the next prepare starts one anew. */
export async function dropSession(srt: WindowsSandboxModules["srt"]): Promise<void> {
  resetWindowsSandboxSession();
  try {
    await srt.SandboxManager.reset();
  } catch (error) {
    noteSuppressedError("windows-sandbox-session.dropSession", error, "best-effort");
  }
}

/** The ready session, or null. */
export function windowsSandboxSession(): WindowsSession | null {
  return session;
}

export function isWindowsSandboxSessionReady(): boolean {
  return session !== null;
}

export function clearWindowsSandboxSessionError(): void {
  sessionError = null;
}

/** Last session-setup failure (surfaced as the readiness reason). */
export function windowsSandboxSessionError(): string | null {
  return sessionError;
}

/**
 * Writable roots of a profile: workspace, toolchain caches, extras (existing
 * only). Not the user's temp folder: a sandboxed command runs as the
 * `srt-sandbox` account with that account's own TEMP, and the library refuses
 * to grant the user's `%TEMP%` as a whole (it sits on the profile read grant's
 * exclusion list), which failed the whole session. A spawn that needs a folder
 * under it names that folder (the file-backed shell's output dir).
 */
export function windowsWritableRoots(input: ShellSandboxProfileInput): string[] {
  const roots = [
    ...(input.workspaceWritable === false ? [] : [input.workspaceRoot]),
    ...resolveToolchainCachePaths(),
    ...(input.extraWritablePaths ?? [])
  ];
  return [
    ...new Set(roots.filter((root) => root && existsSync(root)).map((root) => path.resolve(root)))
  ];
}

export function isCovered(root: string, granted: readonly string[]): boolean {
  const target = root.toLowerCase();
  return granted.some((base) => {
    const prefix = base.toLowerCase();
    return (
      target === prefix || target.startsWith(prefix.endsWith(path.sep) ? prefix : prefix + path.sep)
    );
  });
}

async function profileReadIsCurrent(
  srt: ProfileExclusionModules,
  srtWin: ReturnType<typeof srtWinSpawn>
): Promise<boolean> {
  try {
    return (await srt.getWindowsProfileReadStatusAsync({ srtWin })).state === "current";
  } catch (error) {
    noteSuppressedError("windows-sandbox-session.profileReadIsCurrent", error, "probe");
    return false;
  }
}

async function initializeSession(input: ShellSandboxProfileInput): Promise<void> {
  const helperPath = resolveSrtWinExecutable();
  if (!helperPath)
    throw new Error("The Windows sandbox helper (srt-win.exe) is missing from this installation.");
  const modules = await loadModules();
  const writable = windowsWritableRoots(input);
  clearMisplacedSecretFiles();
  const secrets = secretDenyReadPaths();
  const stateFiles = mokunStateFiles(writable);
  const recorded = await refreshProfileGrant(
    modules.srt,
    srtWinSpawn(helperPath),
    [...secrets, ...stateFiles],
    resolveToolchainCachePaths()
  );
  const stateRecorded = stateFiles.length > 0 && stateFiles.every((file) => recorded.has(file));
  const config = (allowLocalBinding: boolean) => ({
    // Every host is reachable through the session proxy; a spawn only gets the
    // proxy env (and auth token) when its profile allows network.
    network: { allowedDomains: ["*"], deniedDomains: [], allowLocalBinding },
    filesystem: {
      denyRead: sessionSecretDenies(recorded),
      allowWrite: writable,
      denyWrite: []
    },
    windows: { srtWin: { path: helperPath } }
  });
  // Open is the wanted mode; the installed one is unreadable without elevation,
  // but the library's egress probe refuses a mismatch: that install is closed.
  let loopbackOpen = true;
  try {
    await modules.srt.SandboxManager.initialize(config(true));
  } catch (error) {
    if (!hasErrorCode(error, "wfp_loopback_mismatch")) throw error;
    loopbackOpen = false;
    await modules.srt.SandboxManager.reset();
    await modules.srt.SandboxManager.initialize(config(false));
  }
  const user = await modules.srt.getWindowsSandboxUserStatusAsync({
    srtWin: srtWinSpawn(helperPath)
  });
  if (!user.sid)
    throw new Error("The srt-sandbox account has no SID — re-run the Windows sandbox setup.");
  session = {
    modules,
    helperPath,
    sandboxUserSid: user.sid,
    loopbackOpen,
    profileRead: await profileReadIsCurrent(modules.srt, srtWinSpawn(helperPath)),
    userSid: user.realUserSid,
    granted: writable,
    recorded,
    ungrantedFilesIn: stateRecorded ? resolveMokunStateProtection(writable).directories : []
  };
}

/**
 * Ensure the session exists and covers this profile's writable roots.
 * Never throws: a failure is recorded as the readiness reason and spawns keep
 * failing closed until a later prepare succeeds.
 */
export async function prepareWindowsSandboxSession(input: ShellSandboxProfileInput): Promise<void> {
  if (session) {
    try {
      await extendGrants(session, windowsWritableRoots(input));
    } catch (error) {
      // The spawn re-attempts the grant and fails closed with srt-win's error.
      console.warn("[shell-sandbox] windows ACL grant failed:", error);
    }
    return;
  }
  const started = Date.now();
  preparing ??= initializeSession(input)
    .then(() => {
      sessionError = null;
      // Commands wait for this (submit readiness); its length is worth a line in the runtime log.
      console.warn(`[shell-sandbox] windows session ready in ${Date.now() - started} ms`);
    })
    .catch((error: unknown) => {
      sessionError = firstLine(unknownErrorMessage(error));
      console.warn(
        `[shell-sandbox] windows session failed after ${Date.now() - started} ms: ${sessionError}`
      );
    })
    .finally(() => {
      preparing = null;
    });
  await preparing;
}

/**
 * The roots this session has not granted yet and their kept grant; null when all are granted.
 * Each `--write-root` needs its own recorded grant: srt-win refuses a root whose parent alone is
 * granted (a new chat's folder under an already granted one), so this matches exactly.
 */
function missingGrant(
  current: WindowsSession,
  roots: readonly string[]
): { missing: string[]; grant: KeptGrantOptions } | null {
  const granted = new Set(current.granted.map((root) => root.toLowerCase()));
  const missing = roots.filter((root) => !granted.has(root.toLowerCase()));
  if (missing.length === 0) return null;
  return {
    missing,
    grant: {
      sandboxUserSid: current.sandboxUserSid,
      read: [],
      write: current.modules.srt.expandWindowsFsPaths(missing, { mode: "grant" }),
      denyRead: sessionSecretDenies(current.recorded),
      denyWrite: [],
      srtWin: srtWinSpawn(current.helperPath)
    }
  };
}

async function extendGrants(current: WindowsSession, roots: readonly string[]): Promise<void> {
  const next = missingGrant(current, roots);
  if (!next) return;
  if (next.grant.write.length > 0) await current.modules.grantKept(next.grant);
  current.granted.push(...next.missing);
}

export function extendGrantsSync(current: WindowsSession, roots: readonly string[]): void {
  const next = missingGrant(current, roots);
  if (!next) return;
  if (next.grant.write.length > 0) current.modules.grantKeptSync(next.grant);
  current.granted.push(...next.missing);
}

/** The session found the install keeping loopback closed (unknown before a session ran: false). */
export function windowsLoopbackClosed(): boolean {
  return session?.loopbackOpen === false;
}

/** Whether the user's profile is readable to the sandbox account (the grant was current at session start). */
export function windowsProfileReadCurrent(): boolean {
  return session?.profileRead === true;
}
