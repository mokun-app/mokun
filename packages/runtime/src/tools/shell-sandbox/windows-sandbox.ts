/**
 * Windows OS shell containment via Anthropic Sandbox Runtime (`srt-win`).
 *
 * The sandboxed command runs as the dedicated `srt-sandbox` account under a
 * WFP egress fence; it has no rights on the user's files except the explicit
 * ACEs a session grants (and the machine install's profile read grant, which
 * opens the user's profile for reading except the credential stores). The
 * library owns that security model — this module only maps Mokun's
 * `ShellSandboxProfileInput` onto it.
 *
 * The library starts the command with the sandbox account's own profile
 * environment (its USERPROFILE / APPDATA / LOCALAPPDATA / TEMP) and overlays
 * only what it is handed. So that per-user tools (R libraries, pip --user,
 * ~/.gitconfig, ~/.npmrc, JAVA_HOME) behave as on macOS / Linux, the user's
 * tool env is overlaid too, minus what the library or the account owns (PATH,
 * temp, proxy, account identity). The profile location variables follow the
 * user's real profile only while the profile read grant is current — an
 * environment variable grants no right, the ACLs decide — otherwise the
 * account's own profile stays in effect. The overlay travels as `--env` argv, so
 * a spawn past the command-line limit falls back to the profile variables
 * alone. The session:
 *
 *   - one `SandboxManager` session per runtime process, initialized with the
 *     workspace / temp / cache / extra writable roots (session ACL grants) and
 *     the IPC secret read-denies (DENY ACEs);
 *   - writable roots a later spawn needs are granted as kept grants too
 *     (`srt-win acl grant --persistent`), the only kind srt-win accepts once a
 *     session has kept one; later grants only add, never drop a deny;
 *   - the session proxy allows every host; a spawn gets network only when its
 *     profile asks for it (proxy env + auth token), otherwise the WFP fence
 *     keeps it offline — so per-spawn `fullNetwork` stays exact.
 *
 * Session setup is async (srt-win status probes, WFP verify, ACL grants) while
 * spawn sites are sync, so `prepareWindowsSandboxSession` runs ahead of spawns
 * (builtin tool executor, boot) and `buildWindowsSandboxArgv` only wraps.
 * A spawn before the session is ready fails closed with the readiness reason.
 *
 * One-time machine setup (sandbox account + WFP filters, one UAC prompt) is
 * `installWindowsSandbox`, offered to the user by the desktop client.
 */

import { existsSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import {
  canonicalizeSandboxPath,
  resolveMokunStateProtection,
  rootsInsideMokunState,
  resolveDeferredWriteDenials,
  resolveSandboxSecretDenyPaths,
  resolveToolchainCachePaths
} from "./cache-paths.js";
import { readableCredentialFiles } from "./committed-credentials.js";
import {
  credentialRoots,
  findCredentialFiles,
  findUnscannedCredentialDirectories
} from "./credential-deny.js";
import {
  projectConsentPaths,
  checkpointStorePath,
  gitProtectedPaths,
  readOnlyFilePaths
} from "./git-protected-paths.js";
import type { ShellSandboxProfileInput } from "./types.js";
import { setSandboxAccountsSource } from "./windows-repo-ownership.js";
import {
  mokunStateFiles,
  lastingSecretExclusions,
  refreshProfileGrant,
  withoutRecorded,
  type ProfileExclusionModules
} from "./windows-secret-exclusions.js";
import { isAtomicTempSibling } from "../../utils/atomic-write.js";
import { unknownErrorMessage, noteSuppressedError } from "../../utils/unknown-error.js";
import { hasErrorCode } from "./windows-errors.js";
import { grantKeptSync, type KeptGrantOptions } from "./windows-kept-grant.js";

type SrtModule = typeof import("@anthropic-ai/sandbox-runtime");
type SrtWinUtils =
  typeof import("@anthropic-ai/sandbox-runtime/dist/sandbox/windows-sandbox-utils.js");

export interface WindowsSandboxModules {
  srt: Pick<
    SrtModule,
    | "SandboxManager"
    | "checkWindowsDependenciesAsync"
    | "getWindowsSandboxUserStatusAsync"
    | "installWindowsSandboxAsync"
    | "expandWindowsFsPaths"
    | "parseWindowsBinShell"
  > &
    ProfileExclusionModules;
  /** Sync wrapper behind `SandboxManager.wrapWithSandboxArgv` (not re-exported by the package index). */
  wrapCommandWithSandboxWindows: SrtWinUtils["wrapCommandWithSandboxWindows"];
  /** Kept write grant, as `initialize()` makes it (not re-exported by the package index). */
  grantKept: SrtWinUtils["grantWindowsAclPersistent"];
  /** The same grant for a sync spawn site. */
  grantKeptSync: (options: KeptGrantOptions) => void;
}

/**
 * The loopback ports the egress fence lets the sandbox account connect to (the
 * library's `DEFAULT_WINDOWS_PROXY_PORT_RANGE`, which its session proxies take
 * from the bottom): the registry proxy listens in it from the top.
 * @provenance external
 */
const WINDOWS_PROXY_PORT_RANGE = [60080, 60089] as const;

/** Registry proxy ports an offline Windows shell can reach, highest first. */
export const WINDOWS_REGISTRY_PROXY_PORTS: readonly number[] = Array.from(
  { length: WINDOWS_PROXY_PORT_RANGE[1] - WINDOWS_PROXY_PORT_RANGE[0] + 1 },
  (_, offset) => WINDOWS_PROXY_PORT_RANGE[1] - offset
);

/** `argv[1]` sentinel the library prepends for multicall embedders; the standalone exe strips it. */
const SRT_WIN_DISPATCH = "--srt-win";

let modulesOverride: WindowsSandboxModules | null = null;
let modulesPromise: Promise<WindowsSandboxModules> | null = null;

/** Test seam: inject fake library modules (null restores the real import). */
export function setWindowsSandboxModulesForTest(modules: WindowsSandboxModules | null): void {
  modulesOverride = modules;
  modulesPromise = null;
  resetWindowsSandboxSession();
}

function loadModules(): Promise<WindowsSandboxModules> {
  if (modulesOverride) return Promise.resolve(modulesOverride);
  modulesPromise ??= Promise.all([
    import("@anthropic-ai/sandbox-runtime"),
    import("@anthropic-ai/sandbox-runtime/dist/sandbox/windows-sandbox-utils.js")
  ]).then(([srt, utils]) => ({
    srt,
    wrapCommandWithSandboxWindows: utils.wrapCommandWithSandboxWindows,
    grantKept: utils.grantWindowsAclPersistent,
    grantKeptSync
  }));
  return modulesPromise;
}

/**
 * The srt-win broker: `MOKUN_SRT_WIN`, else the exe vendored in the pinned
 * package (`vendor/srt-win/<arch>/srt-win.exe`). The package ships inside the
 * app install, outside every workspace grant, so a sandboxed process cannot
 * replace the broker it is launched by.
 */
export function resolveSrtWinExecutable(): string | null {
  const fromEnv = (process.env.MOKUN_SRT_WIN ?? "").trim();
  if (fromEnv) return existsSync(fromEnv) ? fromEnv : null;
  try {
    const main = createRequire(import.meta.url).resolve("@anthropic-ai/sandbox-runtime");
    const arch = process.arch === "arm64" ? "arm64" : "x64";
    const vendored = path.join(path.dirname(main), "..", "vendor", "srt-win", arch, "srt-win.exe");
    return existsSync(vendored) ? vendored : null;
  } catch (error) {
    noteSuppressedError("windows-sandbox.resolveSrtWinExecutable", error, "probe");
    return null;
  }
}

function firstLine(text: string): string {
  return text.split("\n", 1)[0] ?? text;
}

function srtWinSpawn(exe: string): { exe: string; prependArgs: readonly string[] } {
  return { exe, prependArgs: [SRT_WIN_DISPATCH] };
}

export interface WindowsSandboxProbe {
  helperPath: string | null;
  ready: boolean;
  reason?: string;
  remediation?: string;
  /** The one-time machine setup can be offered (helper present, not provisioned). */
  canInstall: boolean;
}

export const WINDOWS_SANDBOX_SETUP_HINT =
  "Set up the Windows sandbox once (one administrator prompt): Settings › Shell & security › Shell commands › Set up sandbox. " +
  "It creates the dedicated srt-sandbox account and its network fence; your own account and network are not changed.";

/**
 * Machine readiness: helper present, sandbox account provisioned, WFP filters
 * installed. This process's session state is separate
 * (`isWindowsSandboxSessionReady` / `windowsSandboxSessionError`).
 */
export async function probeWindowsSandbox(): Promise<WindowsSandboxProbe> {
  const helperPath = resolveSrtWinExecutable();
  if (!helperPath) {
    return {
      helperPath,
      ready: false,
      canInstall: false,
      reason: "The Windows sandbox helper (srt-win.exe) is missing from this installation.",
      remediation: "Reinstall Mokun, or set MOKUN_SRT_WIN to a trusted srt-win.exe."
    };
  }
  try {
    const { srt } = await loadModules();
    const check = await srt.checkWindowsDependenciesAsync({ srtWin: srtWinSpawn(helperPath) });
    if (check.errors.length > 0) {
      return {
        helperPath,
        ready: false,
        canInstall: true,
        reason: firstLine(check.errors[0] ?? "The Windows sandbox is not set up."),
        remediation: WINDOWS_SANDBOX_SETUP_HINT
      };
    }
    return { helperPath, ready: true, canInstall: false };
  } catch (error) {
    return {
      helperPath,
      ready: false,
      canInstall: true,
      reason: firstLine(unknownErrorMessage(error)),
      remediation: WINDOWS_SANDBOX_SETUP_HINT
    };
  }
}

export interface WindowsSandboxInstallOutcome {
  cancelled: boolean;
  error?: string;
}

/**
 * One-time machine setup (self-elevating, one UAC prompt). Idempotent. Loopback
 * is installed open. An install this session found closed is replaced
 * (`force`); with the mode unknown, a refusal for a differing configuration is
 * retried once with `force`. The running session, which the library would now
 * refuse, is dropped for a fresh one.
 */
export async function installWindowsSandbox(): Promise<WindowsSandboxInstallOutcome> {
  const helperPath = resolveSrtWinExecutable();
  if (!helperPath)
    return { cancelled: false, error: "srt-win.exe is missing from this installation." };
  try {
    const { srt } = await loadModules();
    const install = (force: boolean) =>
      srt.installWindowsSandboxAsync({
        srtWin: srtWinSpawn(helperPath),
        allowLoopback: true,
        ...(force ? { force: true } : {}),
        profileExclude: lastingSecretExclusions(
          os.homedir(),
          secretDenyReadPaths(),
          resolveToolchainCachePaths()
        )
      });
    const closed = session?.loopbackOpen === false;
    const result = await install(closed).catch((error: unknown) =>
      !closed && hasErrorCode(error, "install_config_conflict")
        ? install(true)
        : Promise.reject(error)
    );
    sessionError = null;
    if (result.cancelled !== true) await dropSession(srt);
    return { cancelled: result.cancelled === true };
  } catch (error) {
    return { cancelled: false, error: unknownErrorMessage(error) };
  }
}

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

function resetWindowsSandboxSession(): void {
  session = null;
  preparing = null;
  sessionError = null;
}

/** Release the library's session so the next prepare starts one anew. */
async function dropSession(srt: WindowsSandboxModules["srt"]): Promise<void> {
  resetWindowsSandboxSession();
  try {
    await srt.SandboxManager.reset();
  } catch (error) {
    noteSuppressedError("windows-sandbox.dropSession", error, "best-effort");
  }
}

export function isWindowsSandboxSessionReady(): boolean {
  return session !== null;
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

function isCovered(root: string, granted: readonly string[]): boolean {
  const target = root.toLowerCase();
  return granted.some((base) => {
    const prefix = base.toLowerCase();
    return (
      target === prefix || target.startsWith(prefix.endsWith(path.sep) ? prefix : prefix + path.sep)
    );
  });
}

function secretDenyReadPaths(): string[] {
  const secrets = resolveSandboxSecretDenyPaths();
  return [...secrets.directories, ...secrets.files];
}

async function profileReadIsCurrent(
  srt: ProfileExclusionModules,
  srtWin: ReturnType<typeof srtWinSpawn>
): Promise<boolean> {
  try {
    return (await srt.getWindowsProfileReadStatusAsync({ srtWin })).state === "current";
  } catch (error) {
    noteSuppressedError("windows-sandbox.profileReadIsCurrent", error, "probe");
    return false;
  }
}

async function initializeSession(input: ShellSandboxProfileInput): Promise<void> {
  const helperPath = resolveSrtWinExecutable();
  if (!helperPath)
    throw new Error("The Windows sandbox helper (srt-win.exe) is missing from this installation.");
  const modules = await loadModules();
  const writable = windowsWritableRoots(input);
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
      denyRead: secrets.filter((secret) => !recorded.has(secret)),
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
      denyRead: secretDenyReadPaths().filter((secret) => !current.recorded.has(secret)),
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

function extendGrantsSync(current: WindowsSession, roots: readonly string[]): void {
  const next = missingGrant(current, roots);
  if (!next) return;
  if (next.grant.write.length > 0) current.modules.grantKeptSync(next.grant);
  current.granted.push(...next.missing);
}

/**
 * Build `{argv, env}` for one sandboxed spawn. `command` runs inside the
 * sandbox through `shell` (Git Bash when installed machine-wide, else cmd).
 * Must be spawned with `{ shell: false }` and the returned env.
 */
/**
 * Per-spawn denies the account's ACEs carry: the credential files present now
 * (read), and for writes the git control entries, the rewind store, what
 * runs later (startup folder, `PATH`) inside a write root, and the entries of
 * Mokun's config dir that are not (or hold) a write root (reads of the same
 * entries are denied unless a command legitimately reads them). The sandbox
 * account has no right on the rest of the user's files, so Mokun's config is
 * reachable only when a write root such as the home grants it. A deny ACE needs
 * an existing target, so a file created later is not covered.
 */
export function windowsProjectDenies(input: ShellSandboxProfileInput): {
  denyRead: string[];
  denyWrite: string[];
} {
  const widened = readableCredentialFiles(input);
  const credentialFiles = credentialRoots(input)
    .filter((root) => existsSync(root))
    .flatMap((root) => {
      const resolved = path.resolve(root);
      // A walk cut short cannot list the credential files below it: deny those directories whole.
      return [...findCredentialFiles(resolved), ...findUnscannedCredentialDirectories(resolved)];
    })
    .filter((file) => !widened.has(canonicalizeSandboxPath(file)));
  const writable = windowsWritableRoots(input);
  const git = gitProtectedPaths(input.workspaceRoot);
  const state = resolveMokunStateProtection(writable);
  const stateEntries = state.directories.flatMap((dir) => {
    if (!existsSync(dir)) return [];
    // An atomic write's temp sibling is gone by the time srt-win stamps it, which
    // then leaves a placeholder file of that name behind in the user's config dir.
    return readdirSync(dir)
      .filter((name) => !isAtomicTempSibling(name))
      .map((name) => path.join(dir, name))
      .filter(
        (entry) =>
          !state.writableInside.some((root) => isCovered(entry, [root]) || isCovered(root, [entry]))
      );
  });
  // Mokun's config entries are unreadable too, except what a sandboxed command
  // legitimately reads (skill packages, tool prefixes, its own roots). A deny
  // ACE is inherited and beats a grant, so an entry that holds a readable root
  // stays readable as a whole.
  const readable = [
    ...state.readableInside,
    ...rootsInsideMokunState(state.directories, [input.workspaceRoot, ...credentialRoots(input)])
  ];
  const stateUnreadable = stateEntries.filter(
    (entry) => !readable.some((root) => isCovered(entry, [root]) || isCovered(root, [entry]))
  );
  const denyRead = [...credentialFiles, ...stateUnreadable];
  const consent = projectConsentPaths(input.workspaceRoot);
  const workspaceDenies =
    input.workspaceWritable === false
      ? []
      : [
          ...git.dirs,
          ...git.files,
          checkpointStorePath(input.workspaceRoot).store,
          ...consent.dirs,
          ...consent.files
        ];
  const denyWrite = [
    ...workspaceDenies,
    ...resolveDeferredWriteDenials(workspaceDenies.length > 0 ? [input.workspaceRoot] : []),
    ...readOnlyFilePaths(input.readOnlyFiles),
    ...stateEntries
  ].filter((target) => existsSync(target));
  return { denyRead: [...new Set(denyRead)], denyWrite: [...new Set(denyWrite)] };
}

/** The session found the install keeping loopback closed (unknown before a session ran: false). */
export function windowsLoopbackClosed(): boolean {
  return session?.loopbackOpen === false;
}

/** Whether the user's profile is readable to the sandbox account (the grant was current at session start). */
export function windowsProfileReadCurrent(): boolean {
  return session?.profileRead === true;
}

export function buildWindowsSandboxArgv(
  input: ShellSandboxProfileInput,
  command: string,
  shell: string,
  cwd?: string,
  /** Variables the sandboxed command sees (an offline shell's registry proxy). */
  childEnv?: Readonly<Record<string, string>>,
  /** `childEnv` without the user's tool env: the retry when the command line is too long. */
  leanEnv?: Readonly<Record<string, string>>
): { argv: string[]; env: NodeJS.ProcessEnv } {
  const current = session;
  if (!current) {
    throw new Error(
      `The Windows sandbox is not ready${sessionError ? `: ${sessionError}` : " yet"}. ${WINDOWS_SANDBOX_SETUP_HINT}`
    );
  }
  const writable = windowsWritableRoots(input);
  extendGrantsSync(current, writable);
  const { srt, wrapCommandWithSandboxWindows } = current.modules;
  const denies = withoutRecorded(windowsProjectDenies(input), current);
  const manager = srt.SandboxManager;
  // Offline spawns get no proxy env and no token: the WFP fence blocks every
  // direct connect, so they cannot reach the network at all.
  const httpProxyPort = input.fullNetwork ? manager.getProxyPort() : undefined;
  const socksProxyPort = input.fullNetwork ? manager.getSocksProxyPort() : undefined;
  const proxyAuthToken = input.fullNetwork ? manager.getProxyAuthToken() : undefined;
  const network = {
    ...(httpProxyPort !== undefined ? { httpProxyPort } : {}),
    ...(socksProxyPort !== undefined ? { socksProxyPort } : {}),
    ...(proxyAuthToken !== undefined ? { proxyAuthToken } : {})
  };
  const wrapWith = (setEnvVars: Readonly<Record<string, string>>) =>
    wrapCommandWithSandboxWindows({
      command,
      ...network,
      ...(cwd ? { cwd } : {}),
      // `granted` only records which ACEs exist (they persist on every root this
      // process ever granted). What a command may write is this spawn's set: the
      // `--write-root` capability SIDs in its token, so a root granted for another
      // project stays unwritable here, where this project's denies do not cover it.
      allowWrite: writable,
      writeRoots: writable,
      // `srt-win exec` launches nothing unless this is the installed mode.
      allowLoopback: current.loopbackOpen,
      ...(denies.denyRead.length > 0 ? { denyRead: denies.denyRead } : {}),
      ...(denies.denyWrite.length > 0 ? { denyWrite: denies.denyWrite } : {}),
      setEnvVars,
      binShell: srt.parseWindowsBinShell(shell),
      srtWin: srtWinSpawn(current.helperPath)
    });
  try {
    return wrapWith(childEnv ?? {});
  } catch (error) {
    if (!hasErrorCode(error, "argv_too_long") || !leanEnv) throw error;
    console.warn("[shell-sandbox] windows command line too long: user environment not passed");
    return wrapWith(leanEnv);
  }
}
